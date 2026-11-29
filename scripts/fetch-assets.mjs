#!/usr/bin/env node
/**
 * Fetch and verify the pinned Unkernel assets.
 *
 * Assets are downloaded from the pinned GitHub release into `public/` so that
 * Vite can copy them into the plugin's `web/` output. Large binaries are never
 * committed to Git; this script is the single source of truth for them.
 *
 * Behaviour:
 *  - If the destination already matches the pinned size and SHA-256, skip it.
 *  - Otherwise download to a temp file, verify size + SHA-256, then rename.
 *  - Copy upstream license notices from node_modules/unkernel when present.
 *
 * Optional environment variables:
 *  - GITHUB_TOKEN / GH_TOKEN: sent as a bearer token to avoid GitHub rate limits.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);

// Node's global fetch ignores HTTP(S)_PROXY unless env-proxy support is enabled
// at startup. Re-exec once with it when a proxy is configured, so that
// `node scripts/fetch-assets.mjs` also works on proxied networks.
const PROXY_ENV =
  process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
if (PROXY_ENV && !process.env.FETCH_ASSETS_PROXY_READY) {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, [SELF], {
    stdio: "inherit",
    env: {
      ...process.env,
      FETCH_ASSETS_PROXY_READY: "1",
      NODE_USE_ENV_PROXY: "1",
      NODE_NO_WARNINGS: "1",
    },
  });
  process.exit(result.status ?? 1);
}

const ROOT = resolve(dirname(SELF), "..");
const RELEASE_TAG = "v0.2.0-261128-df6d726";
const RELEASE_BASE = `https://github.com/pithings/unkernel/releases/download/${RELEASE_TAG}`;

const ASSETS = [
  {
    name: "unkernel-up.wasm.gz",
    url: `${RELEASE_BASE}/unkernel-up.wasm.gz`,
    dest: "public/assets/unkernel.wasm.gz",
    size: 3_799_937,
    sha256: "edc5878f208c0493fdd02269b0314917a28dd70028c97362c2a674c8515c2abc",
  },
  {
    name: "alpine.erofs",
    url: `${RELEASE_BASE}/alpine.erofs`,
    dest: "public/distros/alpine.erofs",
    size: 4_046_848,
    sha256: "9d6c94d4bede21d514c1648d82a148b9033445de5e9cf2016ac1ba272b8ce961",
  },
];

const LICENSE_FILES = ["LICENSE", "LICENSE-MIT", "THIRD-PARTY.md"];
const UPSTREAM_PKG = join(ROOT, "node_modules", "unkernel");

const log = (msg) => console.log(`[fetch-assets] ${msg}`);
const warn = (msg) => console.warn(`[fetch-assets] WARN: ${msg}`);
const formatBytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function sha256File(file) {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("error", rejectPromise)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolvePromise(hash.digest("hex")));
  });
}

async function verify(file, asset) {
  try {
    const info = await stat(file);
    if (info.size !== asset.size) {
      return { ok: false, reason: `size ${info.size} != ${asset.size}` };
    }
    const sha256 = await sha256File(file);
    if (sha256 !== asset.sha256) {
      return { ok: false, reason: `sha256 ${sha256} != ${asset.sha256}` };
    }
    return { ok: true };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { ok: false, reason: "missing" };
    }
    throw error;
  }
}

async function fetchToTempFile(asset) {
  const headers = { "user-agent": "ext-unkernel-fetch-assets" };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  const response = await fetch(asset.url, { headers, redirect: "follow" });
  if (!response.ok || !response.body) {
    const hint = response.status === 403 || response.status === 429 ? " (set GITHUB_TOKEN to raise the rate limit)" : "";
    throw new Error(`HTTP ${response.status} ${response.statusText} for ${asset.url}${hint}`);
  }

  const dest = join(ROOT, asset.dest);
  await mkdir(dirname(dest), { recursive: true });
  const temp = `${dest}.part-${process.pid}`;
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
    return temp;
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function replaceFile(temp, dest) {
  try {
    await rename(temp, dest);
  } catch (error) {
    // Windows cannot atomically replace an existing file; fall back to delete + rename.
    if (error.code !== "EEXIST" && error.code !== "EPERM") {
      throw error;
    }
    await rm(dest, { force: true });
    await rename(temp, dest);
  }
}

async function ensureAsset(asset) {
  const dest = join(ROOT, asset.dest);
  const existing = await verify(dest, asset);
  if (existing.ok) {
    log(`✓ ${asset.dest} already verified (${formatBytes(asset.size)})`);
    return;
  }

  log(`${asset.dest} (${existing.reason}); downloading ${asset.name} from ${RELEASE_TAG}`);
  const attempts = 3;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const temp = await fetchToTempFile(asset);
    const check = await verify(temp, asset);
    if (check.ok) {
      await replaceFile(temp, dest);
      log(`✓ ${asset.dest} downloaded and verified (${formatBytes(asset.size)})`);
      return;
    }
    await rm(temp, { force: true });
    warn(`attempt ${attempt}/${attempts}: verification failed for ${asset.name}: ${check.reason}`);
    if (attempt < attempts) {
      await sleep(1_000 * attempt);
    }
  }
  throw new Error(`could not obtain a verified copy of ${asset.name}`);
}

async function copyLicenses() {
  try {
    await access(UPSTREAM_PKG);
  } catch {
    warn("node_modules/unkernel not found; skipping license copy (run `pnpm install` first)");
    return;
  }

  const licenseDir = join(ROOT, "public", "licenses");
  await mkdir(licenseDir, { recursive: true });

  let copied = 0;
  for (const name of LICENSE_FILES) {
    try {
      await copyFile(join(UPSTREAM_PKG, name), join(licenseDir, name));
      copied += 1;
    } catch (error) {
      if (error.code === "ENOENT") {
        warn(`node_modules/unkernel does not ship ${name}`);
      } else {
        throw error;
      }
    }
  }
  log(`✓ public/licenses (${copied}/${LICENSE_FILES.length} files)`);

  try {
    await copyFile(join(UPSTREAM_PKG, "THIRD-PARTY.md"), join(ROOT, "public", "THIRD-PARTY.md"));
    log("✓ public/THIRD-PARTY.md");
  } catch (error) {
    if (error.code === "ENOENT") {
      warn("node_modules/unkernel does not ship THIRD-PARTY.md; public/THIRD-PARTY.md not generated");
    } else {
      throw error;
    }
  }
}

/**
 * Node's global fetch ignores HTTP(S)_PROXY unless the process was started
 * with `--use-env-proxy`. That flag must be set before bootstrap, so when a
 * proxy is configured and it is not active yet, re-run this script once with
 * the flag instead of failing with an opaque "fetch failed".
 */
async function ensureProxySupport() {
  const proxyConfigured = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"].some(
    (name) => process.env[name],
  );
  if (!proxyConfigured || process.env.FETCH_ASSETS_REEXEC === "1") return;
  if (process.execArgv.some((arg) => arg.startsWith("--use-env-proxy"))) return;

  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(
    process.execPath,
    ["--use-env-proxy", "--no-warnings", fileURLToPath(import.meta.url), ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, FETCH_ASSETS_REEXEC: "1" } },
  );
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

async function main() {
  await ensureProxySupport();
  log(`release ${RELEASE_TAG}`);
  await Promise.all(ASSETS.map((asset) => ensureAsset(asset)));
  await copyLicenses();
  log("done");
}

main().catch((error) => {
  console.error(`[fetch-assets] ERROR: ${error.message}`);
  process.exitCode = 1;
});
