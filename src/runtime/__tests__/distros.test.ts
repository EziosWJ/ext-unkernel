import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_DISTROS, listDistros, probeRemoteDistro, resolveDistro } from "../distros";

const IMAGE_URL = "https://cdn.example.com/alpine.erofs";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("distro registry", () => {
  it("ships the two built-in distros with relative/absent URLs", () => {
    expect(BUILTIN_DISTROS.map((distro) => distro.id)).toEqual(["alpine", "none"]);
    expect(BUILTIN_DISTROS[0]).toMatchObject({
      id: "alpine",
      name: "Alpine Linux",
      url: "./distros/alpine.erofs",
      builtin: true,
    });
    expect(BUILTIN_DISTROS[1]).toMatchObject({
      id: "none",
      name: "Base Shell (BusyBox)",
      url: null,
      builtin: true,
    });
  });

  it("merges custom distros after the built-ins and drops colliding ids", () => {
    const merged = listDistros([
      { id: "debian", name: "Debian", url: "https://example.com/debian.erofs", description: "Remote" },
      { id: "alpine", name: "Shadowed Alpine", url: "https://example.com/alpine.erofs" },
      { id: "debian", name: "Duplicate Debian", url: "https://example.com/dup.erofs" },
    ]);

    expect(merged.map((distro) => distro.id)).toEqual(["alpine", "none", "debian"]);
    expect(merged[2]).toEqual({
      id: "debian",
      name: "Debian",
      url: "https://example.com/debian.erofs",
      builtin: false,
      description: "Remote",
    });
  });

  it("resolves built-in, custom and unknown ids", () => {
    const custom = [{ id: "debian", name: "Debian", url: "https://example.com/debian.erofs" }];
    expect(resolveDistro("alpine", custom).url).toBe("./distros/alpine.erofs");
    expect(resolveDistro("none", custom).url).toBeNull();
    expect(resolveDistro("debian", custom).builtin).toBe(false);
    expect(resolveDistro("missing", custom).id).toBe("alpine");
  });
});

describe("probeRemoteDistro", () => {
  it("accepts a 206 response with a readable Content-Range", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(null, {
        status: 206,
        headers: {
          "Content-Range": "bytes 0-63/4194304",
          ETag: '"image-etag"',
          "Last-Modified": "Wed, 21 Oct 2026 07:28:00 GMT",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await probeRemoteDistro(`  ${IMAGE_URL}  `);

    expect(result).toEqual({
      ok: true,
      sizeBytes: 4194304,
      etag: '"image-etag"',
      lastModified: "Wed, 21 Oct 2026 07:28:00 GMT",
    });
    expect(fetchMock).toHaveBeenCalledWith(IMAGE_URL, {
      headers: { Range: "bytes=0-63" },
      cache: "no-cache",
    });
  });

  it("rejects a 200 response with an actionable Range error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("full body", { status: 200 })));

    const result = await probeRemoteDistro(IMAGE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("HTTP 200");
      expect(result.error).toContain("206");
      expect(result.error).toContain("Access-Control-Allow-Origin");
    }
  });

  it("rejects a 206 response that does not expose Content-Range", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 206 })));

    const result = await probeRemoteDistro(IMAGE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Content-Range");
      expect(result.error).toContain("Access-Control-Expose-Headers");
    }
  });

  it("rejects a malformed Content-Range", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(null, { status: 206, headers: { "Content-Range": "bytes 0-63/*" } }),
      ),
    );

    const result = await probeRemoteDistro(IMAGE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("bytes 0-63/*");
  });

  it("explains network and CORS failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));

    const result = await probeRemoteDistro(IMAGE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Failed to fetch");
      expect(result.error).toContain("CORS");
      expect(result.error).toContain("Access-Control-Allow-Origin");
      expect(result.error).toContain("Access-Control-Expose-Headers: Content-Range");
    }
  });

  it("reports other HTTP statuses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("missing", { status: 404, statusText: "Not Found" })));

    const result = await probeRemoteDistro(IMAGE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("HTTP 404");
      expect(result.error).toContain("206");
    }
  });

  it("requires a URL", async () => {
    const result = await probeRemoteDistro("   ");
    expect(result.ok).toBe(false);
  });
});
