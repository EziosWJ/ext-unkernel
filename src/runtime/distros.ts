// Built-in and user supplied distro registry, plus the Range + CORS probe
// (spec 5.1). Built-in images are relative URLs so they resolve under
// /extensions/de.jianwang.unkernel/web/ in every host.
import type { CustomDistro } from "./preferences";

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
    description: "Built-in Alpine 3.24 aarch64 (~4 MiB, Range-loaded)",
  },
  {
    id: "none",
    name: "Base Shell (BusyBox)",
    url: null,
    builtin: true,
    description: "Built-in initramfs shell, zero extra download",
  },
];

/** "Serve it from ..." trailer used by every probe failure. */
const RANGE_CORS_HELP =
  "Serve it from a CORS-enabled host that supports HTTP Range and answers 206 Partial Content, " +
  "with Access-Control-Allow-Origin for this page and Access-Control-Expose-Headers: " +
  "Content-Range, ETag, Last-Modified.";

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
    return { ok: false, error: "Enter the URL of an .erofs or .ext4 image first." };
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
      error:
        `Could not fetch "${target}": ${detail}. ` +
        "If the server is reachable it probably blocks this page by CORS: it must send " +
        "Access-Control-Allow-Origin for this page and Access-Control-Expose-Headers: " +
        "Content-Range, ETag, Last-Modified.",
    };
  }

  if (response.status !== 206) {
    discardBody(response);
    if (response.status === 200) {
      return {
        ok: false,
        error:
          `"${target}" answered HTTP 200 instead of 206 Partial Content, so the server ignores ` +
          `HTTP Range requests and the image cannot be streamed. ${RANGE_CORS_HELP}`,
      };
    }
    const statusText = response.statusText ? ` ${response.statusText}` : "";
    return {
      ok: false,
      error: `"${target}" answered HTTP ${response.status}${statusText}; expected 206 Partial Content. ${RANGE_CORS_HELP}`,
    };
  }

  const contentRange = response.headers.get("Content-Range");
  if (!contentRange) {
    discardBody(response);
    return {
      ok: false,
      error:
        "The 206 response did not expose a Content-Range header, so the image size is unknown. " +
        "Add \"Content-Range\" to Access-Control-Expose-Headers (next to ETag and Last-Modified) " +
        "in the server's CORS configuration.",
    };
  }

  const sizeMatch = /\/(\d+)\s*$/.exec(contentRange);
  const sizeBytes = sizeMatch ? Number(sizeMatch[1]) : NaN;
  if (!sizeMatch || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    discardBody(response);
    return {
      ok: false,
      error:
        `The Content-Range header "${contentRange}" does not end in "/<total size>", so the image size ` +
        `cannot be read. ${RANGE_CORS_HELP}`,
    };
  }

  discardBody(response);
  return {
    ok: true,
    sizeBytes,
    etag: response.headers.get("ETag") ?? null,
    lastModified: response.headers.get("Last-Modified") ?? null,
  };}
