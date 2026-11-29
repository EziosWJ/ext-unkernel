import { afterEach, describe, expect, it, vi } from "vitest";
import { buildNetSpec, validateWispUrl } from "../network";

const PAGE_HTTPS = "https://godesk.example/extensions/de.jianwang.unkernel/web/index.html";
const PAGE_HTTP = "http://localhost:8080/extensions/de.jianwang.unkernel/web/index.html";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateWispUrl", () => {
  it("treats an empty value as valid offline mode", () => {
    expect(validateWispUrl("")).toEqual({ ok: true, url: "" });
    expect(validateWispUrl("   ")).toEqual({ ok: true, url: "" });
  });

  it("accepts absolute wss:// and ws:// URLs", () => {
    expect(validateWispUrl("wss://wisp.example.com/")).toEqual({
      ok: true,
      url: "wss://wisp.example.com/",
    });
    expect(validateWispUrl("  ws://localhost:8080/wisp  ")).toEqual({
      ok: true,
      url: "ws://localhost:8080/wisp",
    });
  });

  it("resolves a relative path against an https page and upgrades to wss", () => {
    vi.stubGlobal("location", { href: PAGE_HTTPS });
    expect(validateWispUrl("/wisp/")).toEqual({ ok: true, url: "wss://godesk.example/wisp/" });
    expect(validateWispUrl("/wisp")).toEqual({ ok: true, url: "wss://godesk.example/wisp" });
  });

  it("resolves a relative path against an http page and upgrades to ws", () => {
    vi.stubGlobal("location", { href: PAGE_HTTP });
    expect(validateWispUrl("/wisp/")).toEqual({ ok: true, url: "ws://localhost:8080/wisp/" });
  });

  it("keeps a relative path when no page URL is available", () => {
    vi.stubGlobal("location", undefined);
    expect(validateWispUrl("/wisp/")).toEqual({ ok: true, url: "/wisp/" });
  });

  it("rejects http(s) and other schemes", () => {
    expect(validateWispUrl("http://wisp.example.com/")).toEqual({
      ok: false,
      error: expect.stringContaining("ws:// or wss://"),
    });
    expect(validateWispUrl("https://wisp.example.com/")).toMatchObject({ ok: false });
    expect(validateWispUrl("ftp://wisp.example.com/")).toMatchObject({ ok: false });
  });

  it("rejects invalid or schemeless input", () => {
    expect(validateWispUrl("wss://")).toMatchObject({ ok: false });
    expect(validateWispUrl("not a url")).toMatchObject({ ok: false });
    expect(validateWispUrl("example.com/wisp")).toMatchObject({ ok: false });
  });

  it("rejects a relative path that resolves to a non-ws scheme", () => {
    vi.stubGlobal("location", { href: "file:///home/user/index.html" });
    const result = validateWispUrl("/wisp/");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("ws:// or wss://");
  });
});

describe("buildNetSpec", () => {
  it("returns undefined for offline settings", () => {
    expect(buildNetSpec("")).toBeUndefined();
    expect(buildNetSpec("   ")).toBeUndefined();
  });

  it("returns a wisp NetSpec for a valid server", () => {
    expect(buildNetSpec("wss://wisp.example.com/")).toEqual({
      kind: "net",
      backend: { kind: "wisp", servers: ["wss://wisp.example.com/"] },
    });
  });

  it("resolves relative paths inside the spec", () => {
    vi.stubGlobal("location", { href: PAGE_HTTPS });
    expect(buildNetSpec("/wisp/")).toEqual({
      kind: "net",
      backend: { kind: "wisp", servers: ["wss://godesk.example/wisp/"] },
    });
  });

  it("throws an actionable error for an invalid URL", () => {
    expect(() => buildNetSpec("http://wisp.example.com/")).toThrow(/ws:\/\/ or wss:\/\//);
  });
});
