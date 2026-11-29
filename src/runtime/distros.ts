// Built-in and user supplied distro registry, plus the Range + CORS probe
// (spec 5.1). Built-in images are relative URLs so they resolve under
// /extensions/de.jianwang.unkernel/web/ in every host.
import type { CustomDistro } from "./preferences";
import { t } from "../i18n/translate";

export interface DistroEntry {
  id: string;
  name: string;
  /** null: boot the bundled initramfs shell (no distro image at all). */
  url: string | null;
  builtin: boolean;
  description?: string;
}

/** The default keeps the previous behaviour of a bare boot. */
export const DEFAULT_DISTRO_ID = "alpine";

export const BUILTIN_DISTROS: readonly DistroEntry[] = [
  {
    id: "alpine",
    name: "Alpine Linux",
    url: "./distros/alpine.erofs",
    builtin: true,
  },
  {
    id: "none",
    name: "Base Shell (BusyBox)",
    url: null,
    builtin: true,
  },
];

/** "Serve it from ..." trailer used by every probe failure. */
function rangeCorsHelp(): string {
  return t("errors.distro.rangeHelp");
}

/** Merge built-in distros with user entries; built-in ids win and duplicates are dropped. */
export function listDistros(customDistros: readonly CustomDistro[] = []): DistroEntry[] {
  const builtinIds = new Set(BUILTIN_DISTROS.map((distro) => distro.id));
  const merged: DistroEntry[] = BUILTIN_DISTROS.map((distro) => ({ ...distro }));
  const seen = new Set(builtinIds);
  for (const distro of customDistros) {
    if (!distro || seen.has(distro.id)) continue;
    seen.add(distro.id);
    merged.push({
      id: distro.id,
      name: distro.name,
      url: distro.url,
      builtin: false,
      ...(distro.description ? { description: distro.description } : {}),
    });
  }
  return merged;
}

/**
 * Resolve a preference id to an entry. Unknown or deleted ids fall back to
 * the default Alpine image so the plugin always has something bootable.
 */
export function resolveDistro(id: string, customDistros: readonly CustomDistro[] = []): DistroEntry {
  const distros = listDistros(customDistros);
  return distros.find((distro) => distro.id === id) ?? distros[0];
}

export interface DistroProbeSuccess {
  ok: true;
  sizeBytes: number;
  etag: string | null;
  lastModified: string | null;
}

export interface DistroProbeFailure {
  ok: false;
  error: string;
}

export type DistroProbeResult = DistroProbeSuccess | DistroProbeFailure;

export interface DistroIndexCandidate {
  name: string;
  file: string;
  url: string;
  size: number;
  sha256: string;
}

export type DistroIndexResult =
  | { ok: true; indexUrl: string; entries: DistroIndexCandidate[] }
  | { ok: false; error: string };

/** Fetch mirror metadata only. Image URLs are resolved for later use. */
export async function fetchDistroIndex(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DistroIndexResult> {
  const target = baseUrl.trim();
  if (!target) return { ok: false, error: t("errors.distroIndex.urlRequired") };

  let indexUrl: string;
  try {
    const base = new URL(target, typeof location === "undefined" ? undefined : location.href);
    if (base.pathname === "distros.json" || base.pathname.endsWith("/distros.json")) {
      indexUrl = base.href;
    } else {
      if (!base.pathname.endsWith("/")) base.pathname += "/";
      indexUrl = new URL("distros.json", base).href;
    }
  } catch {
    return { ok: false, error: t("errors.distroIndex.badUrl", { url: target }) };
  }

  let response: Response;
  try {
    response = await fetchImpl(indexUrl, { cache: "no-cache" });
  } catch {
    return { ok: false, error: t("errors.distroIndex.fetchFailed", { url: indexUrl }) };
  }
  if (!response.ok) {
    discardBody(response);
    return {
      ok: false,
      error: t("errors.distroIndex.httpStatus", { url: indexUrl, status: response.status }),
    };
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return { ok: false, error: t("errors.distroIndex.badJson", { url: indexUrl }) };
  }
  if (
    !parsed || typeof parsed !== "object" ||
    !("distros" in parsed) || !Array.isArray(parsed.distros)
  ) {
    return { ok: false, error: t("errors.distroIndex.badSchema") };
  }
  const rawEntries: unknown[] = parsed.distros;
  if (rawEntries.length === 0) {
    return { ok: false, error: t("errors.distroIndex.empty") };
  }

  const entries: DistroIndexCandidate[] = [];
  for (const [index, entry] of rawEntries.entries()) {
    const invalidEntry = () => ({
      ok: false as const,
      error: t("errors.distroIndex.badEntry", { number: index + 1 }),
    });
    if (!entry || typeof entry !== "object") return invalidEntry();
    const { name, file, size, sha256 } = entry as Record<string, unknown>;
    if (
      typeof name !== "string" || !name.trim() ||
      typeof file !== "string" || !/\.(erofs|ext4)$/i.test(file) ||
      /[/\\:?#]/.test(file) || file.includes("..") ||
      typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 ||
      typeof sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(sha256)
    ) {
      return invalidEntry();
    }
    try {
      entries.push({ name: name.trim(), file, url: new URL(file, indexUrl).href, size, sha256 });
    } catch {
      return invalidEntry();
    }
  }
  return { ok: true, indexUrl, entries };
}

/** Best-effort release of a probe response body we do not read. */
function discardBody(response: Response): void {
  const body = response.body;
  if (!body) return;
  try {
    void body.cancel().catch(() => {});
  } catch {
    // A locked or already consumed stream: nothing to release.
  }
}

/**
 * Probe a remote .erofs/.ext4 URL the way the kernel will read it: one
 * 64-byte Range request. Success needs HTTP 206 plus a readable Content-Range
 * header ending in "/<total size>"; every failure explains what the server
 * must change.
 */
export async function probeRemoteDistro(url: string): Promise<DistroProbeResult> {
  const target = typeof url === "string" ? url.trim() : "";
  if (!target) {
    return { ok: false, error: t("errors.distro.urlRequired") };
  }

  let response: Response;
  try {
    response = await fetch(target, {
      headers: { Range: "bytes=0-63" },
      cache: "no-cache",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: t("errors.distro.fetchFailed", { url: target, detail }),
    };
  }

  if (response.status !== 206) {
    discardBody(response);
    if (response.status === 200) {
      return {
        ok: false,
        error: t("errors.distro.http200", { url: target, help: rangeCorsHelp() }),
      };
    }
    const statusText = response.statusText ? ` ${response.statusText}` : "";
    return {
      ok: false,
      error: t("errors.distro.httpStatus", {
        url: target,
        status: response.status,
        statusText,
        help: rangeCorsHelp(),
      }),
    };
  }

  const contentRange = response.headers.get("Content-Range");
  if (!contentRange) {
    discardBody(response);
    return {
      ok: false,
      error: t("errors.distro.missingContentRange"),
    };
  }

  const sizeMatch = /\/(\d+)\s*$/.exec(contentRange);
  const sizeBytes = sizeMatch ? Number(sizeMatch[1]) : NaN;
  if (!sizeMatch || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    discardBody(response);
    return {
      ok: false,
      error: t("errors.distro.badContentRange", {
        header: contentRange,
        help: rangeCorsHelp(),
      }),
    };
  }

  discardBody(response);
  return {
    ok: true,
    sizeBytes,
    etag: response.headers.get("ETag") ?? null,
    lastModified: response.headers.get("Last-Modified") ?? null,
  };}
