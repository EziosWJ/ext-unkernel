import { afterEach, describe, expect, it, vi } from "vitest";
import { buildNetSpec, probeWispServer, validateFetchRoutes, validateWispUrl } from "../network";

const PAGE_HTTPS = "https://godesk.example/extensions/de.jianwang.unkernel/web/index.html";
const PAGE_HTTP = "http://localhost:8080/extensions/de.jianwang.unkernel/web/index.html";
const WISP_URL = "wss://wisp.example.com/";
const ROUTE = { id: "docs", host: "docs.test", targetUrl: "https://example.com/base" };

afterEach(() => {
  vi.useRealTimers();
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

describe("validateFetchRoutes", () => {
  it("accepts empty routes and maps hostnames to HTTP(S) base URLs", () => {
    expect(validateFetchRoutes([])).toEqual({ ok: true, routes: {} });
    expect(validateFetchRoutes([
      ROUTE,
      { id: "local", host: "Local.Test.", targetUrl: "http://localhost:8080" },
    ])).toEqual({
      ok: true,
      routes: { "docs.test": ROUTE.targetUrl, "local.test": "http://localhost:8080" },
    });
  });

  it.each(["", "https://docs.test", "docs.test/path", "docs .test", "docs.test:80", "."])(
    "rejects invalid hostname %j",
    (host) => {
      expect(validateFetchRoutes([{ ...ROUTE, host }])).toMatchObject({
        ok: false,
        error: expect.stringContaining("hostname"),
      });
    },
  );

  it("rejects duplicate hostnames across case and trailing dots", () => {
    expect(validateFetchRoutes([ROUTE, { ...ROUTE, id: "other", host: "DOCS.TEST." }])).toMatchObject({
      ok: false,
      error: expect.stringContaining("already exists"),
    });
  });

  it.each(["", "https://", "/relative", "ftp://example.com"])("rejects invalid target %j", (targetUrl) => {
    expect(validateFetchRoutes([{ ...ROUTE, targetUrl }])).toMatchObject({
      ok: false,
      error: expect.stringContaining("target URL"),
    });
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

  it.each(["", WISP_URL])("includes fetch routes with Wisp URL %j", (wispUrl) => {
    expect(buildNetSpec(wispUrl, [ROUTE])).toEqual({
      kind: "net",
      backend: {
        kind: "wisp",
        servers: wispUrl ? [wispUrl] : [],
        routes: { [ROUTE.host]: ROUTE.targetUrl },
      },
    });
  });

  it("validates routes and the Wisp URL even when both are supplied", () => {
    expect(() => buildNetSpec(WISP_URL, [{ ...ROUTE, host: "/" }])).toThrow(/hostname/);
    expect(() => buildNetSpec("", [{ ...ROUTE, targetUrl: "ftp://host.test" }])).toThrow(/target URL/);
    expect(() => buildNetSpec("https://host.test", [ROUTE])).toThrow(/ws:\/\/ or wss:\/\//);
  });
});

function createSocketMock() {
  const socket = {
    binaryType: "blob",
    onmessage: null as WebSocket["onmessage"],
    onclose: null as WebSocket["onclose"],
    onerror: null as WebSocket["onerror"],
    close: vi.fn(),
  };
  const constructor = vi.fn(function () {
    return socket;
  });
  return {
    socket: socket as unknown as WebSocket,
    close: socket.close,
    constructor,
    WebSocketImpl: constructor as unknown as typeof WebSocket,
  };
}

describe("probeWispServer", () => {
  it("resolves the URL and reads the first CONTINUE frame's little-endian credit", async () => {
    vi.stubGlobal("location", { href: PAGE_HTTPS });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const { socket, close, constructor, WebSocketImpl } = createSocketMock();
    const result = probeWispServer("/wisp/", { WebSocketImpl });
    expect(constructor).toHaveBeenCalledWith("wss://godesk.example/wisp/");
    expect(socket.binaryType).toBe("arraybuffer");
    const frame = new Uint8Array([3, 0, 0, 0, 0, 0x78, 0x56, 0x34, 0x12]);
    vi.advanceTimersByTime(25);
    socket.onmessage?.(new MessageEvent("message", { data: frame.buffer }));
    await expect(result).resolves.toEqual({
      ok: true,
      url: "wss://godesk.example/wisp/",
      latencyMs: 25,
      initialCredit: 0x12345678,
    });
    expect(close).toHaveBeenCalledOnce();
    expect(socket.onmessage).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { case: "text", data: "hello" },
    { case: "truncated CONTINUE", data: new Uint8Array([3]).buffer },
    { case: "unexpected frame type", data: new Uint8Array(9).buffer },
  ])("rejects $case as a non-Wisp response", async ({ data }) => {
    const { socket, close, WebSocketImpl } = createSocketMock();
    const result = probeWispServer(WISP_URL, { WebSocketImpl });
    socket.onmessage?.(new MessageEvent("message", { data }));
    await expect(result).resolves.toMatchObject({ ok: false, error: expect.stringContaining("CONTINUE") });
    expect(close).toHaveBeenCalledOnce();
  });

  it.each(["onclose", "onerror"] as const)("reports an early %s with connection diagnostics", async (handler) => {
    const { socket, close, WebSocketImpl } = createSocketMock();
    const result = probeWispServer(WISP_URL, { WebSocketImpl });
    // An early close carries no more useful diagnostics than an error.
    const notify = socket[handler] as ((event: Event) => void) | null;
    notify?.(new Event(handler.slice(2)));
    await expect(result).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/reachability.*TLS.*Origin/) });
    expect(close).toHaveBeenCalledOnce();
  });

  it.each([150, undefined])("closes on handshake timeout with timeout override %s", async (timeoutMs) => {
    vi.useFakeTimers();
    const { close, WebSocketImpl } = createSocketMock();
    const result = probeWispServer(WISP_URL, { WebSocketImpl, timeoutMs });
    const deadline = timeoutMs ?? 5000;
    vi.advanceTimersByTime(deadline - 1);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await expect(result).resolves.toMatchObject({ ok: false, error: expect.stringContaining(`${deadline} ms`) });
    expect(close).toHaveBeenCalledOnce();
  });

  it("rejects empty or invalid URLs before opening the socket", async () => {
    const { constructor, WebSocketImpl } = createSocketMock();
    await expect(probeWispServer(" ", { WebSocketImpl })).resolves.toMatchObject({
      ok: false, error: expect.stringContaining("Enter a Wisp server URL"),
    });
    await expect(probeWispServer("https://example.com", { WebSocketImpl })).resolves.toMatchObject({
      ok: false, error: expect.stringContaining("ws:// or wss://"),
    });
    expect(constructor).not.toHaveBeenCalled();
  });

  it("reports unavailable WebSocket support and constructor errors", async () => {
    vi.stubGlobal("WebSocket", undefined);
    await expect(probeWispServer(WISP_URL)).resolves.toMatchObject({
      ok: false, error: expect.stringContaining("WebSocket is unavailable"),
    });
    const WebSocketImpl = function () { throw new Error("constructor failed"); } as unknown as typeof WebSocket;
    await expect(probeWispServer(WISP_URL, { WebSocketImpl })).resolves.toMatchObject({
      ok: false, error: expect.stringContaining("Origin whitelist"),
    });
  });
});
