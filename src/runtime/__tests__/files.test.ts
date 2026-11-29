import { describe, expect, it, vi } from "vitest";
import type { ExecResult, KernelHandle } from "unkernel/web";
import { guestName, listDirectory, parseDirectoryListing, shellQuote } from "../files";

function makeVm(result: Partial<ExecResult<string>> = {}) {
  const exec = vi.fn(
    async (_file: string, _args?: readonly string[], _opts?: { maxBuffer?: number }) => ({
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      exitCode: result.exitCode ?? 0,
      signal: result.signal ?? null,
    }),
  );
  return { exec, vm: { exec } as unknown as KernelHandle };
}

describe("guestName", () => {
  it("keeps an ordinary name as it is", () => {
    expect(guestName("notes.txt")).toBe("notes.txt");
    expect(guestName("My Report (final).pdf")).toBe("My Report (final).pdf");
  });

  it("replaces separators and control characters instead of escaping them", () => {
    expect(guestName("../../etc/passwd")).toBe(".._.._etc_passwd");
    expect(guestName("a\u0000b\nc\td")).toBe("a_b_c_d");
    expect(guestName("dir/file:name")).toBe("dir_file:name");
  });

  it("falls back to \"file\" for empty, dot and dot-dot names", () => {
    expect(guestName("")).toBe("file");
    expect(guestName("   ")).toBe("file");
    expect(guestName(".")).toBe("file");
    expect(guestName(" .. ")).toBe("file");
  });

  it("truncates a long name to 200 UTF-8 bytes, keeping its extension", () => {
    const kept = guestName(`${"x".repeat(300)}.txt`);
    expect(new TextEncoder().encode(kept).length).toBeLessThanOrEqual(200);
    expect(kept.endsWith(".txt")).toBe(true);
    expect(kept.startsWith("x")).toBe(true);
  });

  it("truncates long non-ASCII names on code point boundaries", () => {
    const kept = guestName("😀".repeat(80)); // 320 UTF-8 bytes, 2 UTF-16 units each
    expect(kept).toBe("😀".repeat(50)); // exactly 200 bytes, no lone surrogate
  });
});

describe("shellQuote", () => {
  it("leaves shell-safe paths alone", () => {
    expect(shellQuote("/usr/bin/env")).toBe("/usr/bin/env");
    expect(shellQuote("a_b-c.d@2:1")).toBe("a_b-c.d@2:1");
  });

  it("quotes paths with spaces, globs or a home tilde", () => {
    expect(shellQuote("/tmp/a b.txt")).toBe("'/tmp/a b.txt'");
    expect(shellQuote("~/Downloads/*")).toBe("'~/Downloads/*'");
  });

  it("escapes single quotes inside the name", () => {
    expect(shellQuote("it's")).toBe("'it'\\''s'");
  });
});

describe("parseDirectoryListing", () => {
  it("parses kind, size, mtime and names with spaces", () => {
    const entries = parseDirectoryListing(
      ["dir\t4096\t1700000000\tsub dir", "file\t12\t1700000001\ta file.txt", "symlink\t7\t1700000002\tlatest"].join("\n"),
      "/home/user",
    );

    expect(entries).toEqual([
      { name: "sub dir", path: "/home/user/sub dir", kind: "dir", size: 4096, mtime: 1700000000 },
      { name: "a file.txt", path: "/home/user/a file.txt", kind: "file", size: 12, mtime: 1700000001 },
      { name: "latest", path: "/home/user/latest", kind: "symlink", size: 7, mtime: 1700000002 },
    ]);
  });

  it("sorts directories first, then names alphabetically ignoring case", () => {
    const entries = parseDirectoryListing(
      ["file\t1\t5\tb.txt", "dir\t1\t5\tZeta", "file\t1\t5\tA.txt", "dir\t1\t5\talpha", "symlink\t1\t5\tm"].join("\n"),
      "/",
    );

    expect(entries.map((entry) => entry.name)).toEqual(["alpha", "Zeta", "A.txt", "b.txt", "m"]);
    expect(entries.map((entry) => entry.path)).toEqual(["/alpha", "/Zeta", "/A.txt", "/b.txt", "/m"]);
  });

  it("keeps tabs inside a name (only the first three tabs split the line)", () => {
    const entries = parseDirectoryListing("file\t4\t1700000000\ttab\tname", "/tmp");

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: "tab\tname", path: "/tmp/tab\tname", size: 4 });
  });

  it("reports a missing or unparsable mtime as null and a missing size as 0", () => {
    const entries = parseDirectoryListing(
      ["file\t\t1700000000\tno-size", "file\t9\t\tno-mtime", "file\t9\tnot-a-number\todd"].join("\n"),
      "/tmp",
    );

    expect(entries.map((entry) => [entry.name, entry.size, entry.mtime])).toEqual([
      ["no-mtime", 9, null],
      ["no-size", 0, 1700000000],
      ["odd", 9, null],
    ]);
  });

  it("skips malformed lines, unsafe names, unknown kinds and duplicates", () => {
    const entries = parseDirectoryListing(
      [
        "",
        "garbage without tabs",
        "file\t1",
        "weird\t1\t2\tname",
        "file\t1\t2\t..",
        "file\t1\t2\tdir/name",
        "file\t1\t2\tnode_modules",
        "file\t3\t2\tnode_modules",
      ].join("\n"),
      "/workspace",
    );

    expect(entries).toEqual([
      { name: "node_modules", path: "/workspace/node_modules", kind: "file", size: 1, mtime: 2 },
    ]);
  });

  it("joins paths for / and for a directory with a trailing slash", () => {
    expect(parseDirectoryListing("file\t1\t5\tx", "/")[0]?.path).toBe("/x");
    expect(parseDirectoryListing("file\t1\t5\tx", "/home/u/")[0]?.path).toBe("/home/u/x");
  });

  it("returns no entries for empty output", () => {
    expect(parseDirectoryListing("", "/tmp")).toEqual([]);
    expect(parseDirectoryListing("\n\n", "/tmp")).toEqual([]);
  });
});

describe("listDirectory", () => {
  it("runs one POSIX shell script and parses its output", async () => {
    const { exec, vm } = makeVm({
      stdout: "dir\t4096\t1700000000\tsub dir\nfile\t12\t1700000001\ta.txt\n",
    });

    const entries = await listDirectory(vm, "/home/user");

    expect(entries.map((entry) => entry.name)).toEqual(["sub dir", "a.txt"]);
    expect(entries[0]).toEqual({
      name: "sub dir",
      path: "/home/user/sub dir",
      kind: "dir",
      size: 4096,
      mtime: 1700000000,
    });
    expect(exec).toHaveBeenCalledWith(
      "/bin/sh",
      ["-c", expect.any(String), "sh", "/home/user", "0"],
      { maxBuffer: expect.any(Number) },
    );
  });

  it("passes the hidden-files flag and normalizes a trailing slash", async () => {
    const { exec, vm } = makeVm();

    await listDirectory(vm, "/home/user/", { showHidden: true });

    expect(exec).toHaveBeenCalledWith(
      "/bin/sh",
      ["-c", expect.any(String), "sh", "/home/user", "1"],
      { maxBuffer: expect.any(Number) },
    );
  });

  it("ships a BusyBox-safe script: stat -c with a wc/date fallback and quoted names", async () => {
    const { exec, vm } = makeVm();

    await listDirectory(vm, "/tmp");

    const args = exec.mock.calls[0]![1] ?? [];
    const script = args[1] ?? "";
    expect(script).toContain("stat -c '%s %Y'");
    expect(script).toContain("wc -c");
    expect(script).toContain("date -r");
    expect(script).toContain('[ -h "$f" ]');
    expect(script).toContain("printf '%s\\t%s\\t%s\\t%s\\n'");
    expect(args[3]).toBe("/tmp");
    expect(args[4]).toBe("0");
  });

  it("surfaces the guest's message when the path cannot be listed", async () => {
    const { vm } = makeVm({ exitCode: 1, stderr: "not a directory: /missing\n" });

    await expect(listDirectory(vm, "/missing")).rejects.toThrow("Could not list /missing: not a directory: /missing");
  });

  it("returns an empty list for an empty directory", async () => {
    const { vm } = makeVm({ stdout: "" });

    await expect(listDirectory(vm, "/empty")).resolves.toEqual([]);
  });

  it("refuses an empty path without calling the guest", async () => {
    const { exec, vm } = makeVm();

    await expect(listDirectory(vm, "   ")).rejects.toThrow(TypeError);
    expect(exec).not.toHaveBeenCalled();
  });
});
