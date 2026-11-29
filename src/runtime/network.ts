// Wisp networking stays opt-in: an empty URL means the guest has no eth0 at
// all (fully offline). Anything else must resolve to ws:// or wss:// (spec 5.5).
import type { NetSpec } from "unkernel/web";
import { t } from "../i18n/translate";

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
 * Validate a Wisp server setting. "" (or whitespace) is valid and means
 * offline; ws:// and wss:// URLs pass through normalized; a relative /path is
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

/**
 * Build the createKernel() net spec: undefined when offline, a wisp backend
 * otherwise. Throws with the validation message for an unusable URL.
 */
export function buildNetSpec(wispUrl: string): NetSpec | undefined {
  const result = validateWispUrl(wispUrl);
  if (!result.ok) throw new Error(result.error);
  if (!result.url) return undefined;
  return { kind: "net", backend: { kind: "wisp", servers: [result.url] } };
}
