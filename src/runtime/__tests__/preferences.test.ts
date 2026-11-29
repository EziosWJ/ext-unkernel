import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TERMINAL_FONT_SIZE,
  PREFERENCE_STORAGE_KEY,
  defaultPreferences,
  loadPreferences,
  resetPreferences,
  sanitizePreferences,
  savePreferences,
  type Preferences,
} from "../preferences";

function createStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  } as Storage;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", createStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("preferences defaults", () => {
  it("returns the documented defaults when storage is empty", () => {
    expect(loadPreferences()).toEqual({
      selectedDistroId: "alpine",
      customDistros: [],
      memoryMiB: null,
      persistData: true,
      wispUrl: "",
      fetchRoutes: [],
      terminalFontSize: DEFAULT_TERMINAL_FONT_SIZE,
      terminalRenderer: "dom",
      language: "auto",
    });
  });

  it("returns defaults when localStorage is unavailable", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(loadPreferences()).toEqual(defaultPreferences());
    expect(() => savePreferences(defaultPreferences())).not.toThrow();
    expect(resetPreferences()).toEqual(defaultPreferences());
  });
});

describe("preferences sanitization", () => {
  it("clamps memory and font size, trims strings and filters invalid custom distros", () => {
    const clean = sanitizePreferences({
      selectedDistroId: "   ",
      customDistros: [
        { id: "  ", name: "Empty id", url: "https://example.com/a.erofs" },
        { id: "debian", name: "  Debian  ", url: " https://example.com/debian.erofs ", description: "  " },
        { id: "debian", name: "Duplicate", url: "https://example.com/dup.erofs" },
        { id: 7, name: "Wrong types", url: null },
      ],
      memoryMiB: 32,
      persistData: "yes",
      wispUrl: "  wss://wisp.example.com/  ",
      terminalFontSize: 100,
      terminalRenderer: "canvas",
      language: "fr",
    });

    expect(clean.selectedDistroId).toBe("alpine");
    expect(clean.customDistros).toEqual([
      { id: "debian", name: "Debian", url: "https://example.com/debian.erofs" },
    ]);
    expect(clean.memoryMiB).toBe(64);
    expect(clean.persistData).toBe(true);
    expect(clean.wispUrl).toBe("wss://wisp.example.com/");
    expect(clean.terminalFontSize).toBe(24);
    expect(clean.terminalRenderer).toBe("dom");
    expect(clean.language).toBe("auto");
  });

  it("normalizes fetch routes and keeps the first complete entry for each id and host", () => {
    const targetUrl = "https://example.com/base";
    const clean = sanitizePreferences({
      fetchRoutes: [
        { id: " One ", host: " EXAMPLE.TEST ", targetUrl: ` ${targetUrl} ` },
        { id: "One", host: "other.test", targetUrl },
        { id: "Two", host: "example.test", targetUrl },
        { id: "Two", host: "other.test", targetUrl },
        { id: " ", host: "no-id.test", targetUrl },
        { id: "no-host", targetUrl },
        { id: "no-target", host: "no-target.test", targetUrl: " " },
        null,
      ],
    });
    expect(clean.fetchRoutes).toEqual([
      { id: "One", host: "example.test", targetUrl },
      { id: "Two", host: "other.test", targetUrl },
    ]);
    expect(sanitizePreferences({ fetchRoutes: "bad" }).fetchRoutes).toEqual([]);
  });

  it("accepts every documented language preference and defaults an absent one to auto", () => {
    expect(sanitizePreferences({ language: "zh-CN" }).language).toBe("zh-CN");
    expect(sanitizePreferences({ language: "en" }).language).toBe("en");
    expect(sanitizePreferences({ language: "auto" }).language).toBe("auto");
    expect(sanitizePreferences({}).language).toBe("auto");
    expect(sanitizePreferences({ language: 42 }).language).toBe("auto");
    expect(sanitizePreferences({ language: "ZH-cn" }).language).toBe("auto");
  });

  it("keeps null/auto memory and clamps a too-small font size up", () => {
    const clean = sanitizePreferences({ memoryMiB: null, terminalFontSize: 4 });
    expect(clean.memoryMiB).toBeNull();
    expect(clean.terminalFontSize).toBe(10);
    expect(sanitizePreferences({ memoryMiB: Number.NaN }).memoryMiB).toBeNull();
    expect(sanitizePreferences({ memoryMiB: 512 }).memoryMiB).toBe(512);
    expect(sanitizePreferences({ memoryMiB: 12.9 }).memoryMiB).toBe(64);
  });

  it("falls back to defaults for non-object JSON values", () => {
    expect(sanitizePreferences(null)).toEqual(defaultPreferences());
    expect(sanitizePreferences([])).toEqual(defaultPreferences());
    expect(sanitizePreferences("nope")).toEqual(defaultPreferences());
  });
});

describe("preferences persistence", () => {
  it("saves sanitized JSON under the namespaced key and loads it back", () => {
    const saved = savePreferences({
      selectedDistroId: "debian",
      customDistros: [{ id: "debian", name: "Debian", url: "https://example.com/debian.erofs" }],
      memoryMiB: 1024,
      persistData: false,
      wispUrl: "wss://wisp.example.com/",
      fetchRoutes: [{ id: "docs", host: " Docs.test ", targetUrl: " https://example.com/docs " }],
      terminalFontSize: 15,
      terminalRenderer: "webgl",
      language: "zh-CN",
    });

    expect(localStorage.getItem(PREFERENCE_STORAGE_KEY)).toBe(JSON.stringify(saved));
    expect(PREFERENCE_STORAGE_KEY).toBe("ext-unkernel:v1:preferences");
    expect(loadPreferences()).toEqual(saved);
    expect(loadPreferences().terminalRenderer).toBe("webgl");
    expect(loadPreferences().fetchRoutes).toEqual([
      { id: "docs", host: "docs.test", targetUrl: "https://example.com/docs" },
    ]);
    expect(loadPreferences()).not.toBe(saved);
  });

  it("recovers from corrupt JSON with defaults", () => {
    localStorage.setItem(PREFERENCE_STORAGE_KEY, "{ this is not json");
    expect(loadPreferences()).toEqual(defaultPreferences());

    localStorage.setItem(PREFERENCE_STORAGE_KEY, JSON.stringify({ selectedDistroId: 42 }));
    expect(loadPreferences().selectedDistroId).toBe("alpine");
    expect(loadPreferences().language).toBe("auto");
  });

  it("supplies language, renderer and fetch route defaults for legacy preferences", () => {
    localStorage.setItem(
      PREFERENCE_STORAGE_KEY,
      JSON.stringify({
        selectedDistroId: "none",
        customDistros: [],
        memoryMiB: null,
        persistData: false,
        wispUrl: "",
        terminalFontSize: 12,
      }),
    );

    const loaded = loadPreferences();
    expect(loaded).toMatchObject({
      selectedDistroId: "none",
      persistData: false,
      fetchRoutes: [],
      terminalFontSize: 12,
      terminalRenderer: "dom",
      language: "auto",
    });
  });

  it("reset removes the stored entry and returns defaults", () => {
    savePreferences({ ...defaultPreferences(), selectedDistroId: "none" });
    const reset = resetPreferences();
    expect(localStorage.getItem(PREFERENCE_STORAGE_KEY)).toBeNull();
    expect(reset).toEqual(defaultPreferences());
    expect(loadPreferences()).toEqual(defaultPreferences());
  });

  it("treats a throwing getItem as empty storage", () => {
    const broken = createStorage();
    broken.getItem = () => {
      throw new Error("storage disabled");
    };
    vi.stubGlobal("localStorage", broken);
    expect(loadPreferences()).toEqual(defaultPreferences());
  });

  it("returns a sanitized object even when writes fail", () => {
    const broken = createStorage();
    broken.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    vi.stubGlobal("localStorage", broken);
    const input = {
      ...defaultPreferences(),
      memoryMiB: 32,
      terminalFontSize: 30,
    } satisfies Preferences;
    const clean = savePreferences(input);
    expect(clean.memoryMiB).toBe(64);
    expect(clean.terminalFontSize).toBe(24);
  });
});
