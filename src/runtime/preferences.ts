// UI preferences persisted in localStorage under the ext-unkernel:v1: namespace.
// Only non-sensitive front-end settings live here (no credentials, no image bytes),
// so the plugin behaves the same in GoDesk, the standalone `ext` host and a plain
// static preview (spec 5.4).

import {
  sanitizeLanguagePreference,
  type LanguagePreference,
} from "../i18n/language";

const STORAGE_PREFIX = "ext-unkernel:v1:";

/** localStorage key holding the JSON encoded Preferences object. */
export const PREFERENCE_STORAGE_KEY = `${STORAGE_PREFIX}preferences`;

/** A user supplied remote image entry (spec 5.1). */
export interface CustomDistro {
  id: string;
  name: string;
  url: string;
  description?: string;
}

export interface FetchRouteEntry {
  id: string;
  host: string;
  targetUrl: string;
}

export type TerminalRenderer = "dom" | "webgl";

export interface Preferences {
  /** "alpine" | "none" | the id of a custom distro. */
  selectedDistroId: string;
  customDistros: CustomDistro[];
  /** Kernel memory in MiB, or null to let autoMemoryMiB() decide. */
  memoryMiB: number | null;
  /** Mount the IndexedDB backed /data disk (false = temporary mode). */
  persistData: boolean;
  /** Wisp proxy URL; "" leaves the proxy disabled. */
  wispUrl: string;
  fetchRoutes: FetchRouteEntry[];
  terminalFontSize: number;
  terminalRenderer: TerminalRenderer;
  /** Interface language: "auto" follows navigator.languages. */
  language: LanguagePreference;
}

export const MIN_MEMORY_MIB = 64;
export const MIN_TERMINAL_FONT_SIZE = 10;
export const MAX_TERMINAL_FONT_SIZE = 24;
export const DEFAULT_TERMINAL_FONT_SIZE = 13;
export const DEFAULT_DISTRO_ID = "alpine";

export function defaultPreferences(): Preferences {
  return {
    selectedDistroId: DEFAULT_DISTRO_ID,
    customDistros: [],
    memoryMiB: null,
    persistData: true,
    wispUrl: "",
    fetchRoutes: [],
    terminalFontSize: DEFAULT_TERMINAL_FONT_SIZE,
    terminalRenderer: "dom",
    language: "auto",
  };
}

function sanitizeCustomDistros(value: unknown): CustomDistro[] {
  if (!Array.isArray(value)) return [];
  const distros: CustomDistro[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    if (!id || !name || !url || seen.has(id)) continue;
    seen.add(id);
    const description = typeof entry.description === "string" ? entry.description.trim() : "";
    distros.push(description ? { id, name, url, description } : { id, name, url });
  }
  return distros;
}

function sanitizeFetchRoutes(value: unknown): FetchRouteEntry[] {
  if (!Array.isArray(value)) return [];
  const routes: FetchRouteEntry[] = [];
  const ids = new Set<string>();
  const hosts = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const host = typeof entry.host === "string" ? entry.host.trim().toLowerCase() : "";
    const targetUrl = typeof entry.targetUrl === "string" ? entry.targetUrl.trim() : "";
    if (!id || !host || !targetUrl || ids.has(id) || hosts.has(host)) continue;
    ids.add(id);
    hosts.add(host);
    routes.push({ id, host, targetUrl });
  }
  return routes;
}

function sanitizeMemoryMiB(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(MIN_MEMORY_MIB, Math.floor(value));
}

function sanitizeTerminalFontSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_TERMINAL_FONT_SIZE;
  return Math.min(MAX_TERMINAL_FONT_SIZE, Math.max(MIN_TERMINAL_FONT_SIZE, value));
}

/** Coerce anything read from storage into a complete, valid Preferences object. */
export function sanitizePreferences(value: unknown): Preferences {
  const defaults = defaultPreferences();
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  const raw = value as Record<string, unknown>;
  return {
    selectedDistroId:
      typeof raw.selectedDistroId === "string" && raw.selectedDistroId.trim()
        ? raw.selectedDistroId.trim()
        : defaults.selectedDistroId,
    customDistros: sanitizeCustomDistros(raw.customDistros),
    memoryMiB: sanitizeMemoryMiB(raw.memoryMiB),
    persistData: typeof raw.persistData === "boolean" ? raw.persistData : defaults.persistData,
    wispUrl: typeof raw.wispUrl === "string" ? raw.wispUrl.trim() : defaults.wispUrl,
    fetchRoutes: sanitizeFetchRoutes(raw.fetchRoutes),
    terminalFontSize: sanitizeTerminalFontSize(raw.terminalFontSize),
    terminalRenderer: raw.terminalRenderer === "webgl" ? "webgl" : "dom",
    language: sanitizeLanguagePreference(raw.language),
  };
}

/** localStorage, or null when the browser disables it (private mode, policy). */
function getStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Read the saved preferences; missing, corrupt or unavailable storage yields defaults. */
export function loadPreferences(): Preferences {
  const storage = getStorage();
  if (!storage) return defaultPreferences();
  let raw: string | null;
  try {
    raw = storage.getItem(PREFERENCE_STORAGE_KEY);
  } catch {
    return defaultPreferences();
  }
  if (!raw) return defaultPreferences();
  try {
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return defaultPreferences();
  }
}

/** Sanitize and persist the preferences; storage failures are swallowed (returned object still applies). */
export function savePreferences(preferences: Preferences): Preferences {
  const clean = sanitizePreferences(preferences);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(PREFERENCE_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Quota exceeded or storage disabled: keep working with in-memory preferences.
    }
  }
  return clean;
}

/** Remove the persisted entry and return the defaults. */
export function resetPreferences(): Preferences {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(PREFERENCE_STORAGE_KEY);
    } catch {
      // Nothing to clear, or storage is unavailable.
    }
  }
  return defaultPreferences();
}
