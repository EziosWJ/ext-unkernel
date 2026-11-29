// Language preference and "auto" detection. Everything here is a pure
// function of its arguments (a navigator-like object), so the resolution rules
// can be tested outside a browser; the helpers at the bottom only read
// globalThis.navigator.

export type UiLanguage = "zh-CN" | "en";

/** "auto" follows the browser's language list; the other values are explicit. */
export type LanguagePreference = "auto" | UiLanguage;

export const DEFAULT_LANGUAGE_PREFERENCE: LanguagePreference = "auto";

/** The shape this module needs from navigator (also how tests inject one). */
export interface NavigatorLanguageSource {
  languages?: readonly unknown[];
  language?: unknown;
}

export function isUiLanguage(value: unknown): value is UiLanguage {
  return value === "zh-CN" || value === "en";
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === "auto" || isUiLanguage(value);
}

/** Coerce anything read from storage (or a form) to a valid preference. */
export function sanitizeLanguagePreference(value: unknown): LanguagePreference {
  return isLanguagePreference(value) ? value : DEFAULT_LANGUAGE_PREFERENCE;
}

/**
 * navigator.languages, else navigator.language. Only string entries count;
 * an empty or malformed list falls back to the singular value.
 */
function languageTags(source: NavigatorLanguageSource | null | undefined): string[] {
  if (!source || typeof source !== "object") return [];
  const tags: string[] = [];
  if (Array.isArray(source.languages)) {
    for (const entry of source.languages) {
      if (typeof entry === "string") tags.push(entry);
    }
  }
  if (tags.length === 0 && typeof source.language === "string") tags.push(source.language);
  return tags;
}

/** Any "zh..." tag (case-insensitive) means Simplified Chinese; anything else means English. */
export function detectBrowserLanguage(
  source: NavigatorLanguageSource | null | undefined,
): UiLanguage {
  return languageTags(source).some((tag) => tag.toLowerCase().startsWith("zh")) ? "zh-CN" : "en";
}

/** Resolve a stored preference: auto asks the browser, an explicit value wins. */
export function resolveLanguage(
  preference: LanguagePreference,
  source: NavigatorLanguageSource | null | undefined,
): UiLanguage {
  return preference === "auto" ? detectBrowserLanguage(source) : preference;
}

/** This browser's navigator object, or undefined outside a browser. */
export function browserLanguageSource(): NavigatorLanguageSource | undefined {
  const navigator = (globalThis as { navigator?: NavigatorLanguageSource }).navigator;
  return navigator && typeof navigator === "object" ? navigator : undefined;
}

/** Resolve the preference against the current browser's language list. */
export function resolveCurrentLanguage(preference: LanguagePreference): UiLanguage {
  return resolveLanguage(preference, browserLanguageSource());
}
