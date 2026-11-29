import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_DISTROS, fetchDistroIndex, listDistros, probeRemoteDistro, resolveDistro } from "../distros";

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

describe("fetchDistroIndex", () => {
  const mirror = "https://mirror.example.com/v0.2";
  const indexUrl = `${mirror}/distros.json`;
  const alpine = { name: "Alpine", file: "alpine.erofs", size: 4194304, sha256: "a".repeat(64) };
  const debian = { name: "Debian", file: "debian.ext4", size: 62914560, sha256: "B".repeat(64) };

  it.each([mirror, `${mirror}/`, indexUrl])("fetches only the index for %s", async (url) => {
    const fetchMock = vi.fn(async () => Response.json({ distros: [alpine, debian] }));

    await expect(fetchDistroIndex(`  ${url}  `, fetchMock)).resolves.toEqual({
      ok: true,
      indexUrl,
      entries: [
        { ...alpine, url: `${mirror}/${alpine.file}` },
        { ...debian, url: `${mirror}/${debian.file}` },
      ],
    });
    expect(fetchMock.mock.calls).toEqual([[indexUrl, { cache: "no-cache" }]]);
  });

  it("resolves a relative mirror URL against the plugin location", async () => {
    const page = "https://host.example.com/extensions/de.jianwang.unkernel/web/";
    vi.stubGlobal("location", { href: page });
    const fetchMock = vi.fn(async () => Response.json({ distros: [alpine] }));

    await expect(fetchDistroIndex("./mirror", fetchMock)).resolves.toMatchObject({
      ok: true,
      indexUrl: `${page}mirror/distros.json`,
      entries: [{ url: `${page}mirror/alpine.erofs` }],
    });
    expect(fetchMock.mock.calls).toEqual([[`${page}mirror/distros.json`, { cache: "no-cache" }]]);
  });

  it.each([
    ["  ", "Enter a mirror"],
    ["./mirror", "mirror URL is invalid"],
  ])("rejects an unusable URL (%j) before fetching", async (url, error) => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(fetchDistroIndex(url, fetchMock)).resolves.toEqual({
      ok: false,
      error: expect.stringContaining(error),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a network or CORS failure", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(fetchDistroIndex(mirror, fetchMock)).resolves.toEqual({
      ok: false,
      error: expect.stringContaining("CORS"),
    });
  });

  it.each([
    ["a non-OK status", () => new Response(null, { status: 404 }), "HTTP 404"],
    ["malformed JSON", () => new Response("{"), "invalid JSON"],
    ["a null index", () => Response.json(null), "must contain a distros array"],
    ["a missing distros array", () => Response.json({}), "must contain a distros array"],
    ["a non-array distros field", () => Response.json({ distros: {} }), "must contain a distros array"],
    ["an empty index", () => Response.json({ distros: [] }), "no distro entries"],
  ])("rejects %s", async (_label, response, error) => {
    await expect(fetchDistroIndex(mirror, async () => response())).resolves.toEqual({
      ok: false,
      error: expect.stringContaining(error),
    });
  });

  it.each([
    ["a null entry", null],
    ["a blank name", { ...alpine, name: " " }],
    ["a non-string name", { ...alpine, name: 2 }],
    ["an empty filename", { ...alpine, file: "" }],
    ["an unsupported extension", { ...alpine, file: "alpine.zip" }],
    ["a parent directory", { ...alpine, file: "../alpine.erofs" }],
    ["a filename containing two dots", { ...alpine, file: "alpine..erofs" }],
    ["an absolute image URL", { ...alpine, file: "https://other.example/alpine.erofs" }],
    ["a zero size", { ...alpine, size: 0 }],
    ["a fractional size", { ...alpine, size: 1.5 }],
    ["an unsafe integer size", { ...alpine, size: Number.MAX_SAFE_INTEGER + 1 }],
    ["a string size", { ...alpine, size: "100" }],
    ["a short hash", { ...alpine, sha256: "f".repeat(63) }],
    ["a non-hex hash", { ...alpine, sha256: "g".repeat(64) }],
  ])("rejects the entire index when it contains %s", async (_label, entry) => {
    const fetchMock = vi.fn(async () => Response.json({ distros: [alpine, entry] }));
    await expect(fetchDistroIndex(mirror, fetchMock)).resolves.toEqual({
      ok: false,
      error: expect.stringContaining("Distro entry 2"),
    });
    expect(fetchMock.mock.calls).toEqual([[indexUrl, { cache: "no-cache" }]]);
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
