import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  detectBrowserLanguage,
  isLanguagePreference,
  resolveLanguage,
  sanitizeLanguagePreference,
} from "../../i18n/language";
import { en, zhCN, type MessageKey } from "../../i18n/messages";
import {
  applyDocumentLanguage,
  getActiveLanguage,
  setActiveLanguage,
  t,
  translate,
} from "../../i18n/translate";

afterEach(() => {
  setActiveLanguage("en");
  vi.unstubAllGlobals();
});

describe("browser language detection", () => {
  it("honors an explicit preference without consulting the browser", () => {
    expect(resolveLanguage("en", { languages: ["zh-CN"] })).toBe("en");
    expect(resolveLanguage("zh-CN", { languages: ["en-US"] })).toBe("zh-CN");
  });

  it("auto scans every navigator.languages entry for a zh tag", () => {
    expect(resolveLanguage("auto", { languages: ["en-US", "zh-CN"] })).toBe("zh-CN");
    expect(resolveLanguage("auto", { languages: ["fr-FR", "en-GB"] })).toBe("en");
  });

  it("matches zh case-insensitively and accepts regional variants", () => {
    expect(detectBrowserLanguage({ languages: ["ZH-hans-CN"] })).toBe("zh-CN");
    expect(detectBrowserLanguage({ languages: ["zh-Hant-TW", "en"] })).toBe("zh-CN");
  });

  it("falls back to navigator.language when the list is missing or empty", () => {
    expect(resolveLanguage("auto", { language: "zh-CN" })).toBe("zh-CN");
    expect(resolveLanguage("auto", { languages: [], language: "zh" })).toBe("zh-CN");
    expect(resolveLanguage("auto", { languages: ["en"], language: "zh" })).toBe("en");
  });

  it("ignores malformed entries and defaults to English without navigator", () => {
    expect(
      detectBrowserLanguage({ languages: [42, null, "de-DE"] as unknown[] }),
    ).toBe("en");
    expect(resolveLanguage("auto", null)).toBe("en");
    expect(resolveLanguage("auto", undefined)).toBe("en");
    expect(detectBrowserLanguage({})).toBe("en");
  });

  it("sanitizes stored preferences to auto for unknown values", () => {
    expect(DEFAULT_LANGUAGE_PREFERENCE).toBe("auto");
    expect(isLanguagePreference("auto")).toBe(true);
    expect(isLanguagePreference("zh-CN")).toBe(true);
    expect(isLanguagePreference("en")).toBe(true);
    expect(isLanguagePreference("fr")).toBe(false);
    expect(isLanguagePreference(null)).toBe(false);
    expect(sanitizeLanguagePreference("en")).toBe("en");
    expect(sanitizeLanguagePreference("ZH-cn")).toBe("auto");
    expect(sanitizeLanguagePreference(undefined)).toBe("auto");
  });
});

describe("message dictionary", () => {
  const keys = Object.keys(en) as MessageKey[];

  it("defines exactly the same keys in English and Chinese", () => {
    expect(Object.keys(zhCN).sort()).toEqual([...keys].sort());
  });

  it("has no empty or whitespace-only values", () => {
    for (const key of keys) {
      expect(en[key].trim(), `en:${key}`).not.toBe("");
      expect(zhCN[key].trim(), `zh:${key}`).not.toBe("");
    }
  });

  it("uses the same interpolation placeholders in both languages", () => {
    const placeholders = (message: string): string[] =>
      [...message.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]!).sort();

    for (const key of keys) {
      expect(placeholders(zhCN[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it("translates and interpolates in both languages", () => {
    expect(translate("en", "boot.progress.titleStarting", { distro: "Alpine Linux" })).toBe(
      "Starting Alpine Linux",
    );
    expect(translate("zh-CN", "boot.progress.titleStarting", { distro: "Alpine Linux" })).toBe(
      "正在启动 Alpine Linux",
    );
    expect(translate("zh-CN", "common.close")).toBe("关闭");
  });

  it("leaves a missing parameter visible and ignores extra ones", () => {
    expect(translate("en", "boot.progress.titleStarting")).toBe("Starting {distro}");
    expect(
      translate("en", "common.close", { unused: "ignored" }),
    ).toBe("Close");
  });

  it("t() follows the active language", () => {
    setActiveLanguage("en");
    expect(getActiveLanguage()).toBe("en");
    expect(t("common.cancel")).toBe("Cancel");
    setActiveLanguage("zh-CN");
    expect(getActiveLanguage()).toBe("zh-CN");
    expect(t("common.cancel")).toBe("取消");
  });
});

describe("applyDocumentLanguage", () => {
  it("sets the document lang attribute when a document exists", () => {
    const documentElement = { lang: "" };
    vi.stubGlobal("document", { documentElement });
    applyDocumentLanguage("zh-CN");
    expect(documentElement.lang).toBe("zh-CN");
    applyDocumentLanguage("en");
    expect(documentElement.lang).toBe("en");
  });

  it("does nothing outside a browser", () => {
    expect(() => applyDocumentLanguage("en")).not.toThrow();
  });
});
