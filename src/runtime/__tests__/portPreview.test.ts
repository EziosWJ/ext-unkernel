import { describe, expect, it, vi } from "vitest";
import {
  MAX_PREVIEW_RESPONSE_BYTES,
  normalizeGuestRequestPath,
  parseRequestHeaders,
  requestGuestPort,
  validateGuestPort,
} from "../portPreview";

const request = { port: 8000, method: "GET", path: "/" };
const encoder = new TextEncoder();

describe("validateGuestPort", () => {
  it.each([1, "8000", 65535, " 80 "])("accepts %j", (port) => {
    expect(validateGuestPort(port)).toBe(Number(port));
  });

  it.each([0, 65536, 1.5, "1.5", "abc", "", "  ", "0x50", "8e3", "80junk", NaN])(
    "rejects %j",
    (port) => expect(() => validateGuestPort(port)).toThrow(/whole-number port from 1 to 65535/i),
  );
});

describe("normalizeGuestRequestPath", () => {
  it.each([
    ["", "/"],
    ["  ", "/"],
    [" health?full=1 ", "/health?full=1"],
    ["/assets/index.html", "/assets/index.html"],
  ])("normalizes %j to %s", (input, expected) => {
    expect(normalizeGuestRequestPath(input)).toBe(expected);
  });

  it.each([" http://example.com ", "https://example.com", "data:text/plain,hello", "health\ncheck", "/check\0", "/check\t"])(
    "rejects %j",
    (input) => expect(() => normalizeGuestRequestPath(input)).toThrow(/request path/i),
  );
});

describe("parseRequestHeaders", () => {
  it("ignores blank lines and splits only on the first colon", () => {
    expect(parseRequestHeaders("\r\nAccept: application/json\r\n   \r\nX-Meta: scheme:value\nX-Empty:")).toEqual({
      Accept: "application/json",
      "X-Meta": "scheme:value",
      "X-Empty": "",
    });
    expect(parseRequestHeaders("   \n")).toEqual({});
  });

  it.each(["missing separator", ": value", "Bad Name: value", "X-Tab\t: value", "X-Nul\0: value"])(
    "reports the line number for %j",
    (line) => expect(() => parseRequestHeaders(`Accept: */*\n\n${line}`)).toThrow(/line 3/i),
  );

  it("keeps __proto__ as an ordinary header name", () => {
    const headers = parseRequestHeaders("__proto__: value");
    expect(Object.hasOwn(headers, "__proto__")).toBe(true);
    expect(headers.__proto__).toBe("value");
  });
});

describe("requestGuestPort", () => {
  it("passes the guest URL, method, headers, body, and signal to vm.fetch", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const signal = new AbortController().signal;
    const headers = { "Content-Type": "application/json" };
    const result = await requestGuestPort({ fetch }, {
      ...request,
      method: "POST",
      path: " api?q=1 ",
      headers,
      body: "{}",
      signal,
    });

    expect(fetch).toHaveBeenCalledExactlyOnceWith("http://127.0.0.1:8000/api?q=1", {
      method: "POST",
      headers,
      body: "{}",
      signal,
    });
    expect(result).toMatchObject({ status: 204, bodyText: "", bodyBytes: 0, truncated: false });
  });

  it.each([["GET", "unused"], ["HEAD", "unused"], ["PUT", ""], ["DELETE", undefined]])(
    "omits the body when sending %s with input %j",
    async (method, body) => {
      const fetch = vi.fn().mockResolvedValue(new Response(null));
      await requestGuestPort({ fetch }, { ...request, method, body });
      expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:8000/", expect.objectContaining({ method, body: undefined }));
    },
  );

  it("validates port and path before connecting", async () => {
    const fetch = vi.fn();
    await expect(requestGuestPort({ fetch }, { ...request, port: 0 })).rejects.toThrow(/port/i);
    await expect(requestGuestPort({ fetch }, { ...request, path: "http://example.com" })).rejects.toThrow(/path/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns JSON metadata and response headers", async () => {
    const contentType = "Application/Problem+JSON; charset=utf-8";
    const body = '{"status":404,"detail":"未找到"}';
    const fetch = vi.fn().mockResolvedValue(new Response(body, {
      status: 404,
      statusText: "Not Found",
      headers: { "Content-Type": contentType, "X-Guest": "value" },
    }));

    const result = await requestGuestPort({ fetch }, request);
    expect(result).toMatchObject({
      status: 404,
      statusText: "Not Found",
      headers: [["content-type", contentType], ["x-guest", "value"]],
      contentType,
      isJson: true,
      isHtml: false,
      isText: true,
      bodyText: body,
      bodyBytes: encoder.encode(body).length,
      truncated: false,
    });
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it.each(["text/html; charset=utf-8", "application/xhtml+xml"])("detects HTML for %s", async (contentType) => {
    const body = "<p>Hello</p>";
    const fetch = vi.fn().mockResolvedValue(new Response(body, { headers: { "Content-Type": contentType } }));
    expect(await requestGuestPort({ fetch }, request)).toMatchObject({
      isHtml: true,
      isJson: false,
      isText: true,
      bodyText: body,
    });
  });

  it.each(["text/plain", "application/xml", "application/svg+xml", "application/javascript", "application/octet-stream"])(
    "decodes printable UTF-8 for %s",
    async (contentType) => {
      const body = "Hello\t世界\r\n";
      const fetch = vi.fn().mockResolvedValue(new Response(encoder.encode(body), {
        headers: { "Content-Type": contentType },
      }));
      expect(await requestGuestPort({ fetch }, request)).toMatchObject({
        isHtml: false,
        isJson: false,
        isText: true,
        bodyText: body,
      });
    },
  );

  it.each([[0x61, 0x00, 0x62], [0x89, 0x50, 0x4e], [0x61, 0x1b, 0x62]].map((bytes) => ({ bytes })))(
    "reports non-text bytes $bytes as binary",
    async ({ bytes }) => {
      const fetch = vi.fn().mockResolvedValue(new Response(Uint8Array.from(bytes), {
        headers: { "Content-Type": "application/octet-stream" },
      }));
      expect(await requestGuestPort({ fetch }, request)).toMatchObject({
        isHtml: false,
        isJson: false,
        isText: false,
        bodyText: "",
        bodyBytes: bytes.length,
      });
    },
  );

  it("clips an overflowing chunk and cancels the reader", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("abc"));
        controller.enqueue(encoder.encode("defgh"));
      },
      cancel,
    });
    const fetch = vi.fn().mockResolvedValue(new Response(stream));
    expect(await requestGuestPort({ fetch }, { ...request, maxResponseBytes: 5 })).toMatchObject({
      bodyText: "abcde",
      bodyBytes: 5,
      truncated: true,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stream.locked).toBe(false);
  });

  it("does not truncate a stream that ends exactly at the cap", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("abcde"));
    expect(await requestGuestPort({ fetch }, { ...request, maxResponseBytes: 5 })).toMatchObject({
      bodyText: "abcde",
      bodyBytes: 5,
      truncated: false,
    });
  });

  it("caps the default preview at 2 MiB", async () => {
    expect(MAX_PREVIEW_RESPONSE_BYTES).toBe(2 * 1024 * 1024);
    const fetch = vi.fn().mockResolvedValue(new Response(new Uint8Array(MAX_PREVIEW_RESPONSE_BYTES + 1)));
    expect(await requestGuestPort({ fetch }, request)).toMatchObject({
      bodyBytes: MAX_PREVIEW_RESPONSE_BYTES,
      truncated: true,
    });
  });

  it("preserves printable UTF-8 when the cap splits a multibyte character", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(encoder.encode("a中")));
    expect(await requestGuestPort({ fetch }, { ...request, maxResponseBytes: 2 })).toMatchObject({
      isText: true,
      bodyText: "a",
      bodyBytes: 2,
      truncated: true,
    });
  });

  it("uses and caps arrayBuffer when the stream is unavailable", async () => {
    const response = new Response(null);
    const arrayBuffer = vi.spyOn(response, "arrayBuffer").mockResolvedValue(encoder.encode("abcdef").buffer);
    const fetch = vi.fn().mockResolvedValue(response);
    expect(await requestGuestPort({ fetch }, { ...request, maxResponseBytes: 3 })).toMatchObject({
      bodyText: "abc",
      bodyBytes: 3,
      truncated: true,
    });
    expect(arrayBuffer).toHaveBeenCalledTimes(1);
  });

  it.each([
    Object.assign(new Error("closed"), { code: "ECONNREFUSED" }),
    new Error("kwtty: ECONNREFUSED"),
    new Error("Connection refused"),
  ])("adds the guest loopback hint for %j", async (error) => {
    const fetch = vi.fn().mockRejectedValue(error);
    await expect(requestGuestPort({ fetch }, request)).rejects.toThrow(
      /Nothing is listening on 127\.0\.0\.1:8000 inside the guest/i,
    );
  });

  it("preserves the original AbortError even if its message mentions refusal", async () => {
    const error = new DOMException("connection refused", "AbortError");
    const fetch = vi.fn().mockRejectedValue(error);
    await expect(requestGuestPort({ fetch }, request)).rejects.toBe(error);
  });

  it("propagates cancellation during response streaming", async () => {
    const controller = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        controller.signal.addEventListener("abort", () => streamController.error(controller.signal.reason), { once: true });
      },
    });
    const fetch = vi.fn().mockResolvedValue(new Response(stream));
    const result = requestGuestPort({ fetch }, { ...request, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await expect(result).rejects.toBe(controller.signal.reason);
    expect(stream.locked).toBe(false);
  });
});
