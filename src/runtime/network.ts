// Guest networking is opt-in through a Wisp server, HTTP fetch routes, or both.
import type { NetSpec } from "unkernel/web";
import { t } from "../i18n/translate";
import type { FetchRouteEntry } from "./preferences";

export type WispUrlResult = { ok: true; url: string } | { ok: false; error: string };

/** A leading scheme such as "wss:" / "http:" (relative paths do not match). */
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

function locationHref(): string | null {
  const location = (globalThis as { location?: { href?: unknown } }).location;
  return typeof location?.href === "string" && location.href ? location.href : null;
}

function resolveRelativePath(path: string): WispUrlResult {
  const base = locationHref();
  if (!base) {
    // No page URL to resolve against (e.g. outside a browser): keep the path;
    // the caller decides whether that is usable.
    return { ok: true, url: path };
  }
  try {
    const resolved = new URL(path, base);
    const href = resolved.href.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
    if (!/^ws(s)?:/i.test(href)) {
      return {
        ok: false,
        error: t("errors.wisp.relativeNonWs", { path, protocol: resolved.protocol }),
      };
    }
    return { ok: true, url: href };
  } catch {
    return {
      ok: false,
      error: t("errors.wisp.resolveFailed", { path }),
    };
  }
}

/**
 * Validate a Wisp server setting. "" (or whitespace) disables Wisp;
 * ws:// and wss:// URLs pass through normalized; a relative /path is
 * resolved against location.href and http(s) is upgraded to ws(s).
 */
export function validateWispUrl(raw: string): WispUrlResult {
  const input = typeof raw === "string" ? raw.trim() : "";
  if (!input) return { ok: true, url: "" };

  if (!SCHEME_PATTERN.test(input)) {
    if (!input.startsWith("/")) {
      return {
        ok: false,
        error: t("errors.wisp.noScheme", { input }),
      };
    }
    return resolveRelativePath(input);
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return {
      ok: false,
      error: t("errors.wisp.invalidUrl", { input }),
    };
  }
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    return {
      ok: false,
      error: t("errors.wisp.badScheme", { protocol: parsed.protocol }),
    };
  }
  return { ok: true, url: parsed.href };
}

export function validateFetchRoutes(
  entries: readonly FetchRouteEntry[],
): { ok: true; routes: Record<string, string> } | { ok: false; error: string } {
  const routes = new Map<string, string>();
  for (const entry of entries) {
    const host = entry.host.toLowerCase().replace(/\.$/, "");
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(host) || !/[a-z0-9]/.test(host)) {
      return { ok: false, error: t("errors.fetchRoutes.host", { host: entry.host }) };
    }
    if (routes.has(host)) {
      return { ok: false, error: t("errors.fetchRoutes.duplicate", { host }) };
    }
    const targetUrl = entry.targetUrl.trim();
    try {
      const { protocol } = new URL(targetUrl);
      if (protocol === "http:" || protocol === "https:") {
        routes.set(host, targetUrl);
        continue;
      }
    } catch {
      // Missing or malformed URL.
    }
    return { ok: false, error: t("errors.fetchRoutes.target", { host }) };
  }
  return { ok: true, routes: Object.fromEntries(routes) };
}

/** Build the createKernel() network spec, or return undefined for offline mode. */
export function buildNetSpec(wispUrl: string, fetchRoutes: readonly FetchRouteEntry[] = []): NetSpec | undefined {
  const wisp = validateWispUrl(wispUrl);
  if (!wisp.ok) throw new Error(wisp.error);
  const validated = validateFetchRoutes(fetchRoutes);
  if (!validated.ok) throw new Error(validated.error);
  const { routes } = validated;
  const hasRoutes = fetchRoutes.length > 0;
  if (!wisp.url && !hasRoutes) return undefined;
  return {
    kind: "net",
    backend: { kind: "wisp", servers: wisp.url ? [wisp.url] : [], ...(hasRoutes ? { routes } : {}) },
  };
}

export type WispProbeResult =
  | { ok: true; url: string; latencyMs: number; initialCredit: number }
  | { ok: false; error: string };

export async function probeWispServer(
  rawUrl: string,
  opts?: { timeoutMs?: number; WebSocketImpl?: typeof WebSocket },
): Promise<WispProbeResult> {
  const wisp = validateWispUrl(rawUrl);
  if (!wisp.ok) return wisp;
  const { url } = wisp;
  if (!url) return { ok: false, error: t("errors.wisp.probeRequired") };

  const WebSocketImpl = opts?.WebSocketImpl ?? globalThis.WebSocket;
  if (typeof WebSocketImpl !== "function") {
    return { ok: false, error: t("errors.wisp.probeUnavailable") };
  }

  const started = performance.now();
  let socket: WebSocket;
  try {
    socket = new WebSocketImpl(url);
  } catch {
    return { ok: false, error: t("errors.wisp.probeConnection") };
  }
  socket.binaryType = "arraybuffer";

  return new Promise((resolve) => {
    const timeoutMs = opts?.timeoutMs ?? 5000;
    const timer = setTimeout(() => {
      finish({ ok: false, error: t("errors.wisp.probeTimeout", { ms: timeoutMs }) });
    }, timeoutMs);

    function finish(result: WispProbeResult) {
      clearTimeout(timer);
      socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close();
      resolve(result);
    }

    socket.onerror = socket.onclose = () => {
      finish({ ok: false, error: t("errors.wisp.probeConnection") });
    };
    socket.onmessage = ({ data }) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : null;
      if (!bytes || bytes.byteLength < 9 || bytes[0] !== 3) {
        finish({ ok: false, error: t("errors.wisp.probeProtocol") });
        return;
      }
      const initialCredit = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(5, true);
      finish({ ok: true, url, latencyMs: Math.round(performance.now() - started), initialCredit });
    };
  });
}
