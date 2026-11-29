// Translation lookup plus the process-wide active language used by runtime
// modules (the kernel controller, Wisp validation, file and storage helpers)
// that produce user-visible status lines before React renders them. React
// components use the context in I18nContext.tsx; App keeps both in sync.

import type { UiLanguage } from "./language";
import { en, zhCN, type MessageKey, type TranslateParams } from "./messages";

export type TFunction = (key: MessageKey, params?: TranslateParams) => string;

export type { MessageKey, TranslateParams };

/** Fill {name} placeholders; an absent parameter leaves the placeholder intact. */
export function translate(
  language: UiLanguage,
  key: MessageKey,
  params?: TranslateParams,
): string {
  const template: string = language === "zh-CN" ? zhCN[key] : en[key];
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

/** A translator bound to one language (stable while the language is unchanged). */
export function createTranslator(language: UiLanguage): TFunction {
  return (key, params) => translate(language, key, params);
}

// English until main.tsx resolves the saved preference, which happens before
// the first React render; runtime events can only occur after that. Keeping
// this default deterministic also keeps the Node test suite language-stable.
let activeLanguage: UiLanguage = "en";

export function setActiveLanguage(language: UiLanguage): void {
  activeLanguage = language;
}

export function getActiveLanguage(): UiLanguage {
  return activeLanguage;
}

/** Translate with the current active language (for non-React runtime modules). */
export const t: TFunction = (key, params) => translate(activeLanguage, key, params);

/** Keep the document's lang attribute in step with the interface language. */
export function applyDocumentLanguage(language: UiLanguage): void {
  if (typeof document !== "undefined") document.documentElement.lang = language;
}
