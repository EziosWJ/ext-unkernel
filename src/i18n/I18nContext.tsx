// React seam for the dictionary: App owns the language preference, builds the
// value once per language and every component reads it through useI18n().

import { createContext, useContext, type ReactNode } from "react";
import type { UiLanguage } from "./language";
import { createTranslator, type TFunction } from "./translate";

export interface I18nValue {
  language: UiLanguage;
  t: TFunction;
}

export function createI18nValue(language: UiLanguage): I18nValue {
  return { language, t: createTranslator(language) };
}

const I18nContext = createContext<I18nValue | null>(null);

export interface I18nProviderProps {
  value: I18nValue;
  children: ReactNode;
}

export function I18nProvider({ value, children }: I18nProviderProps) {
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** The current language and its translator; every UI component uses this. */
export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n() must be used inside I18nProvider.");
  return value;
}
