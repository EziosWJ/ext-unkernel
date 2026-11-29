import { describe, expect, it, vi } from "vitest";
import type { ExecResult, KernelHandle } from "unkernel/web";
import {
  createAbortError,
  createDirectory,
  guestName,
  listDirectory,
  MAX_TEXT_EDIT_BYTES,
  parseDirectoryListing,
  readPaths,
  readTextFile,
  removeEntries,
  renameEntry,
  shellQuote,
  uploadFile,
  validateEntryName,
  writeTextFile,
} from "../files";

function makeVm(result: Partial<ExecResult<string>> = {}) {
  const exec = vi.fn(
    async (_file: string, _args?: readonly string[], _opts?: { maxBuffer?: number; signal?: AbortSignal }) => ({
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      exitCode: result.exitCode ?? 0,
      signal: result.signal ?? null,
    }),
  );
  const spawn = vi.fn(async (_file: string, _args: readonly string[], _opts: { pty: false }) => makeProcess());
  return { exec, spawn, vm: { exec, spawn } as unknown as KernelHandle };
}

const encoder = new TextEncoder();

function byteStream(chunks: Uint8Array<ArrayBuffer>[], keepOpen = false) {
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (!keepOpen) controller.close();
    },
    cancel,
  });
  return { stream, cancel };
}

function makeProcess({
  chunks = [],
  stderr = "",
  exitCode = 0,
  keepOpen = false,
  onWrite,
}: {
  chunks?: Uint8Array<ArrayBuffer>[];
  stderr?: string;
  exitCode?: number;
  keepOpen?: boolean;
  onWrite?: () => void;
} = {}) {
  const output = byteStream(chunks, keepOpen);
  const write = vi.fn((_chunk: Uint8Array) => { onWrite?.(); });
  const closeInput = vi.fn();
  const abortInput = vi.fn();
  return {
    stdin: new WritableStream({ write, close: closeInput, abort: abortInput }),
    stdout: output.stream,
    stderr: byteStream(stderr ? [encoder.encode(stderr)] : []).stream,
    ended: Promise.resolve({ type: "exit" as const, code: exitCode }),
    close: vi.fn(async () => {}),
    write,
    closeInput,
    abortInput,
    cancelOutput: output.cancel,
  };
}

describe("transfer cancellation", () => {
  it("creates a standard Error with the AbortError name and optional message", () => {
    expect(createAbortError()).toBeInstanceOf(Error);
    expect(createAbortError()).toMatchObject({ name: "AbortError", message: "Aborted" });
    expect(createAbortError("Cancelled")).toMatchObject({ name: "AbortError", message: "Cancelled" });
  });

  it("rejects already aborted operations before contacting the Guest", async () => {
    const { exec, spawn, vm } = makeVm();
    const signal = AbortSignal.abort("custom abort reason");
    const path = "/work/example";
    const file = new File(["data"], "example");

    await expect(uploadFile(vm, file, { signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(readPaths(vm, [path], { signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(readTextFile(vm, path, { signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(writeTextFile(vm, path, "data", { signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(exec).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("closes a subprocess that becomes available after cancellation", async () => {
    const { spawn, vm } = makeVm();
    const p = makeProcess();
    const pending = Promise.withResolvers<typeof p>();
    spawn.mockReturnValue(pending.promise);
    const controller = new AbortController();

    const writing = writeTextFile(vm, "/file", "data", { signal: controller.signal });
    controller.abort();
    await expect(writing).rejects.toMatchObject({ name: "AbortError" });
    pending.resolve(p);
    await pending.promise;
    expect(p.close).toHaveBeenCalledOnce();
    expect(p.write).not.toHaveBeenCalled();
  });
});

describe("uploadFile", () => {
  it("streams bytes to the Guest and reports cumulative progress", async () => {
    const { spawn, vm } = makeVm();
    const chunks = [encoder.encode("ab"), encoder.encode("世界")];
    const file = new File(chunks, "a file.txt");
    vi.spyOn(file, "stream").mockReturnValue(byteStream(chunks).stream);
    const p = makeProcess({ chunks: [encoder.encode("/work/a file.txt")] });
    spawn.mockResolvedValue(p);
    const onBytes = vi.fn();

    await expect(uploadFile(vm, file, { dir: "/work", onBytes })).resolves.toBe("/work/a file.txt");
    expect(onBytes.mock.calls).toEqual([[2], [8]]);
    expect(p.write.mock.calls.map(([chunk]) => chunk)).toEqual(chunks);
    expect(p.closeInput).toHaveBeenCalledOnce();
    const [program, args, options] = spawn.mock.calls[0]!;
    expect(program).toBe("/bin/sh");
    expect(args).toEqual(["-c", expect.stringContaining(`trap 'rm -f "$t"' EXIT`), "sh", "a file.txt", "8", "/work"]);
    expect(options).toEqual({ pty: false });
  });

  it("closes the subprocess and cancels the input when aborted during transfer", async () => {
    const { spawn, vm } = makeVm();
    const controller = new AbortController();
    const removed = vi.spyOn(controller.signal, "removeEventListener");
    const input = byteStream([encoder.encode("ab")], true);
    const file = new File(["abcd"], "example");
    vi.spyOn(file, "stream").mockReturnValue(input.stream);
    const p = makeProcess({ onWrite: () => controller.abort() });
    spawn.mockResolvedValue(p);
    const onBytes = vi.fn();

    await expect(uploadFile(vm, file, { signal: controller.signal, onBytes })).rejects.toMatchObject({ name: "AbortError" });
    expect(p.close).toHaveBeenCalledOnce();
    expect(onBytes.mock.calls).toEqual([[2]]);
    expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
    await vi.waitFor(() => {
      expect(input.cancel).toHaveBeenCalledOnce();
      expect(p.abortInput).toHaveBeenCalledOnce();
    });
    expect(p.closeInput).not.toHaveBeenCalled();
  });
});

describe("readPaths", () => {
  it("combines downloaded chunks into a blob and reports cumulative byte counts", async () => {
    const { spawn, vm } = makeVm();
    const p = makeProcess({ chunks: [encoder.encode("abc"), encoder.encode("世界")] });
    spawn.mockResolvedValue(p);
    const onBytes = vi.fn();

    const { name, blob } = await readPaths(vm, ["/work/example.txt"], { onBytes });
    expect(name).toBe("example.txt");
    expect(blob.size).toBe(9);
    expect(await blob.text()).toBe("abc世界");
    expect(onBytes.mock.calls).toEqual([[3], [9]]);
    expect(spawn).toHaveBeenCalledWith("cat", ["--", "/work/example.txt"], { pty: false });
    expect(p.closeInput).toHaveBeenCalledOnce();
  });

  it("archives multiple paths and rejects an empty selection", async () => {
    const { exec, spawn, vm } = makeVm();

    await expect(readPaths(vm, [])).rejects.toThrow("Select at least one Guest entry.");
    expect(spawn).not.toHaveBeenCalled();
    await expect(readPaths(vm, ["/work/-one", "/else/two"])).resolves.toMatchObject({ name: "files.tar.gz" });
    expect(exec).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledWith("tar", ["-czf", "-", "-C", "/", "./work/-one", "./else/two"], { pty: false });
  });

  it("cancels the reader and closes the subprocess when aborted during download", async () => {
    const { spawn, vm } = makeVm();
    const controller = new AbortController();
    const p = makeProcess({ chunks: [encoder.encode("ab")], keepOpen: true });
    spawn.mockResolvedValue(p);
    const onBytes = vi.fn(() => controller.abort("user cancelled"));

    await expect(readPaths(vm, ["/work/example"], { signal: controller.signal, onBytes })).rejects.toMatchObject({ name: "AbortError" });
    expect(onBytes.mock.calls).toEqual([[2]]);
    expect(p.cancelOutput).toHaveBeenCalledOnce();
    expect(p.close).toHaveBeenCalledOnce();
  });

  it("rejects a failed Guest command after reading its output", async () => {
    const { spawn, vm } = makeVm();
    spawn.mockResolvedValue(makeProcess({ chunks: [encoder.encode("partial")], stderr: "Permission denied\n", exitCode: 1 }));
    await expect(readPaths(vm, ["/work/example"])).rejects.toThrow("Permission denied");
  });
});

describe("Guest entry management", () => {
  it("trims names and counts the UTF-8 byte length", () => {
    expect(validateEntryName("  .新文件  ")).toBe(".新文件");
    expect(validateEntryName("界".repeat(85))).toBe("界".repeat(85));
    expect(() => validateEntryName("界".repeat(86))).toThrow("255 UTF-8 bytes");
  });

  it.each(["", "  ", ".", " .. ", "a/b", "a\0b", "a\nb", "a\u007fb"])("rejects the invalid name %j", (name) => {
    expect(() => validateEntryName(name)).toThrow("Enter a name");
  });

  it("creates an entry inside an absolute parent", async () => {
    const { exec, vm } = makeVm();
    await expect(createDirectory(vm, "/work///", "  -new folder  ")).resolves.toBe("/work/-new folder");
    expect(exec).toHaveBeenCalledWith("/bin/sh", ["-c", 'mkdir -- "$1"', "sh", "/work/-new folder"]);
  });

  it("renames an entry within the same directory and skips a no-op", async () => {
    const { exec, vm } = makeVm();
    await expect(renameEntry(vm, "/work/old", " old ")).resolves.toBe("/work/old");
    expect(exec).not.toHaveBeenCalled();
    await expect(renameEntry(vm, "/work/old", " new 'file' ")).resolves.toBe("/work/new 'file'");
    expect(exec).toHaveBeenCalledWith("/bin/sh", ["-c", expect.stringContaining('[ ! -e "$dst" ] && [ ! -L "$dst" ]'), "sh", "/work/old", "/work/new 'file'"]);
  });

  it("reports an existing file or symlink as a rename conflict", async () => {
    const { vm } = makeVm({ exitCode: 2 });
    await expect(renameEntry(vm, "/old", "new")).rejects.toThrow("An entry already exists at /new.");
  });

  it("removes all selected entries in one command", async () => {
    const { exec, vm } = makeVm();
    await expect(removeEntries(vm, ["/work/has spaces", "/work/-dir/"])).resolves.toBeUndefined();
    expect(exec).toHaveBeenCalledWith("/bin/sh", ["-c", 'rm -rf -- "$@"', "sh", "/work/has spaces", "/work/-dir"]);
  });

  it.each(["/", "///", "", "relative", "/work/..", "/."])("guards invalid rename and removal paths such as %j", async (path) => {
    const { exec, vm } = makeVm();
    await expect(renameEntry(vm, path, "new")).rejects.toThrow("Expected an absolute path");
    await expect(removeEntries(vm, ["/work/valid", path])).rejects.toThrow("Expected an absolute path");
    expect(exec).not.toHaveBeenCalled();
  });

  it("rejects an empty removal selection", async () => {
    const { exec, vm } = makeVm();
    await expect(removeEntries(vm, [])).rejects.toThrow("Select at least one Guest entry.");
    expect(exec).not.toHaveBeenCalled();
  });

  it("surfaces Guest failures for creation, rename and removal", async () => {
    const { vm } = makeVm({ exitCode: 1, stderr: "permission denied\n" });
    await expect(createDirectory(vm, "/", "new")).rejects.toThrow("Could not create directory /new: permission denied");
    await expect(renameEntry(vm, "/old", "new")).rejects.toThrow("Could not rename /old: permission denied");
    await expect(removeEntries(vm, ["/old"])).rejects.toThrow("Could not remove the selected entries: permission denied");
  });
});

describe("readTextFile", () => {
  it("checks the size and decodes UTF-8 across chunks, stripping a BOM", async () => {
    const bytes = encoder.encode("\uFEFFHi 世界");
    const { exec, spawn, vm } = makeVm({ stdout: `  ${bytes.byteLength}\n` });
    spawn.mockResolvedValue(makeProcess({ chunks: [bytes.subarray(0, 1), bytes.subarray(1, 7), bytes.subarray(7)] }));

    await expect(readTextFile(vm, "/work/hello")).resolves.toEqual({ text: "Hi 世界", size: bytes.byteLength });
    const [program, args] = exec.mock.calls[0]!;
    expect(program).toBe("/bin/sh");
    expect(args).toEqual(["-c", expect.any(String), "sh", "/work/hello"]);
    expect(args?.[1]).toContain('[ -f "$1" ]');
    expect(args?.[1]).toContain('stat -L -c %s -- "$1"');
    expect(args?.[1]).toContain('wc -c < "$1"');
    expect(spawn).toHaveBeenCalledWith("cat", ["--", "/work/hello"], { pty: false });
  });

  it("rejects a file over 512 KiB before spawning cat", async () => {
    const { spawn, vm } = makeVm({ stdout: String(MAX_TEXT_EDIT_BYTES + 1) });
    await expect(readTextFile(vm, "/large")).rejects.toThrow("The text editor limit is 524288 bytes.");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("cancels cat if the file grows past the limit during the read", async () => {
    const { spawn, vm } = makeVm({ stdout: "2" });
    const p = makeProcess({ chunks: [encoder.encode("12"), encoder.encode("34")], keepOpen: true });
    spawn.mockResolvedValue(p);

    await expect(readTextFile(vm, "/growing", { maxBytes: 3 })).rejects.toThrow("The text editor limit is 3 bytes.");
    expect(p.cancelOutput).toHaveBeenCalledOnce();
    expect(p.close).toHaveBeenCalledOnce();
  });

  it("rejects binary content containing a NUL byte", async () => {
    const { spawn, vm } = makeVm({ stdout: "3" });
    spawn.mockResolvedValue(makeProcess({ chunks: [encoder.encode("a"), new Uint8Array([0, 98])] }));
    await expect(readTextFile(vm, "/binary")).rejects.toThrow("Cannot open /binary as text because it contains a NUL byte.");
  });

  it("rejects a non-regular path before spawning cat", async () => {
    const { spawn, vm } = makeVm({ exitCode: 2 });
    await expect(readTextFile(vm, "/directory")).rejects.toThrow("This path does not point to a regular file: /directory");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("aborts an in-flight size check and never spawns cat", async () => {
    const { exec, spawn, vm } = makeVm();
    exec.mockImplementation(() => new Promise(() => {}));
    const controller = new AbortController();
    const reading = readTextFile(vm, "/file", { signal: controller.signal });
    expect(exec).toHaveBeenCalledWith("/bin/sh", expect.any(Array), expect.objectContaining({ signal: controller.signal }));
    controller.abort();
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("cancels the reader and closes cat on abort", async () => {
    const { spawn, vm } = makeVm({ stdout: "3" });
    const p = makeProcess({ chunks: [encoder.encode("ab")], keepOpen: true });
    spawn.mockResolvedValue(p);
    const controller = new AbortController();
    const reading = readTextFile(vm, "/file", { signal: controller.signal });
    await vi.waitFor(() => expect(p.closeInput).toHaveBeenCalledOnce());
    controller.abort();
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(p.cancelOutput).toHaveBeenCalledOnce();
    expect(p.close).toHaveBeenCalledOnce();
  });
});

describe("writeTextFile", () => {
  it("sends UTF-8 bytes and their length to the staged write command", async () => {
    const { spawn, vm } = makeVm();
    const p = makeProcess();
    spawn.mockResolvedValue(p);

    await expect(writeTextFile(vm, "/work/hello", "Hi 世界")).resolves.toEqual({ size: 9 });
    expect(p.write.mock.calls.map(([chunk]) => chunk)).toEqual([encoder.encode("Hi 世界")]);
    expect(p.closeInput).toHaveBeenCalledOnce();
    const [program, args, options] = spawn.mock.calls[0]!;
    expect(program).toBe("/bin/sh");
    expect(args).toEqual(["-c", expect.any(String), "sh", "/work/hello", "9"]);
    const script = args[1];
    expect(script).toContain("mktemp");
    expect(script).toContain(`trap 'rm -f -- "$t"' EXIT`);
    expect(script).toContain('[ "$size" -eq "$2" ]');
    expect(script).toContain('stat -L -c %a -- "$1"');
    expect(script).toContain('chmod -- "$mode" "$t"');
    expect(script).toContain('mv -fT -- "$t" "$1"');
    expect(options).toEqual({ pty: false });
  });

  it("rejects an oversize UTF-8 write before spawning a subprocess", async () => {
    const { spawn, vm } = makeVm();
    await expect(writeTextFile(vm, "/file", "世界", { maxBytes: 5 })).rejects.toThrow("The text editor limit is 5 bytes.");
    await expect(writeTextFile(vm, "/file", "a".repeat(MAX_TEXT_EDIT_BYTES + 1))).rejects.toThrow("The text editor limit is 524288 bytes.");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("surfaces a failed Guest write", async () => {
    const { spawn, vm } = makeVm();
    spawn.mockResolvedValue(makeProcess({ stderr: "no space left\n", exitCode: 1 }));
    await expect(writeTextFile(vm, "/file", "hi")).rejects.toThrow("Could not save /file: no space left");
  });

  it("closes the subprocess and aborts its input during a write", async () => {
    const { spawn, vm } = makeVm();
    const controller = new AbortController();
    const p = makeProcess({ onWrite: () => controller.abort() });
    spawn.mockResolvedValue(p);

    await expect(writeTextFile(vm, "/file", "hi", { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(p.close).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(p.abortInput).toHaveBeenCalledOnce());
    expect(p.closeInput).not.toHaveBeenCalled();
  });
});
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
