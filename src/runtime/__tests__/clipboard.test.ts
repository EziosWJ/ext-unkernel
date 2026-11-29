import { afterEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard, createOsc52Parser, readTextFromClipboard } from "../clipboard";

afterEach(() => vi.unstubAllGlobals());

function stubCopyDocument() {
  const textarea = { style: {}, focus: vi.fn(), select: vi.fn(), remove: vi.fn() };
  const append = vi.fn();
  const createElement = vi.fn(() => textarea);
  const execCommand = vi.fn(() => true);
  vi.stubGlobal("document", { activeElement: null, body: { append }, createElement, execCommand });
  return { textarea, append, createElement, execCommand };
}

describe("terminal clipboard", () => {
  it("uses the Clipboard API for writes and reads", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn().mockResolvedValue("clipboard text");
    vi.stubGlobal("navigator", { clipboard: { writeText, readText } });
    const { execCommand } = stubCopyDocument();

    await expect(copyTextToClipboard("selection")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("selection");
    expect(execCommand).not.toHaveBeenCalled();
    await expect(readTextFromClipboard()).resolves.toBe("clipboard text");
  });

  it.each([
    ["unavailable", undefined],
    ["throws", { writeText: () => { throw new Error("Denied"); } }],
    ["rejects", { writeText: () => Promise.reject(new Error("Denied")) }],
  ])("falls back to a temporary textarea when the Clipboard API is %s", async (_, clipboard) => {
    vi.stubGlobal("navigator", { clipboard });
    const { textarea, append, createElement, execCommand } = stubCopyDocument();

    await expect(copyTextToClipboard("selection")).resolves.toBe(true);
    expect(createElement).toHaveBeenCalledWith("textarea");
    expect(textarea).toMatchObject({ value: "selection", readOnly: true });
    expect(append).toHaveBeenCalledWith(textarea);
    expect(textarea.select).toHaveBeenCalledOnce();
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(textarea.remove).toHaveBeenCalledOnce();
  });

  it("reports unsuccessful fallback copies and removes the textarea", async () => {
    vi.stubGlobal("navigator", undefined);
    const { textarea, execCommand } = stubCopyDocument();
    execCommand.mockImplementation(() => { throw new Error("Denied"); });

    await expect(copyTextToClipboard("selection")).resolves.toBe(false);
    expect(textarea.remove).toHaveBeenCalledOnce();
  });

  it("returns null when reads are rejected or unavailable", async () => {
    vi.stubGlobal("navigator", { clipboard: { readText: () => Promise.reject(new Error("Denied")) } });
    await expect(readTextFromClipboard()).resolves.toBeNull();
    vi.stubGlobal("navigator", undefined);
    await expect(readTextFromClipboard()).resolves.toBeNull();
  });

  it("handles empty text and missing browser globals", async () => {
    vi.stubGlobal("navigator", undefined);
    vi.stubGlobal("document", undefined);
    await expect(copyTextToClipboard("")).resolves.toBe(false);
    await expect(copyTextToClipboard("selection")).resolves.toBe(false);
  });
});

describe("createOsc52Parser", () => {
  const encoder = new TextEncoder();

  function setup() {
    const onWrite = vi.fn();
    const parser = createOsc52Parser(onWrite);
    return { onWrite, push: (chunk: string) => parser.push(encoder.encode(chunk)), reset: parser.reset };
  }

  it("reads BEL- and ST-terminated writes among other terminal output", () => {
    const { push, onWrite } = setup();
    push("before\x1b]0;title\x07\x1b]52;c;aGVsbG8=\x07middle\x1b]52;p;d29ybGQ=\x1b\\after");
    expect(onWrite.mock.calls).toEqual([["hello"], ["world"]]);
  });

  it.each(["\x07", "\x1b\\"])("carries every byte of a sequence across separate pushes (%j)", (terminator) => {
    const { push, onWrite } = setup();
    const sequence = `\x1b]52;;5L2g5aW977yMVW5rZXJuZWwh${terminator}`;
    for (const byte of sequence.slice(0, -1)) push(byte);
    expect(onWrite).not.toHaveBeenCalled();
    push(sequence.slice(-1));
    expect(onWrite).toHaveBeenCalledExactlyOnceWith("你好，Unkernel!");
  });

  it("strips ASCII whitespace from the base64 payload", () => {
    const { push, onWrite } = setup();
    push("\x1b]52;c; aG\tVs\nb\rG\v8\f= \x07");
    expect(onWrite).toHaveBeenCalledExactlyOnceWith("hello");
  });

  it.each(["?", "", " \t\r\n"])("ignores a query or empty payload (%j)", (payload) => {
    const { push, onWrite } = setup();
    push(`\x1b]52;c;${payload}\x07`);
    expect(onWrite).not.toHaveBeenCalled();
  });

  it.each(["bad!", "A", "aGVsbG8==", "aG\u00a0VsbG8="])("ignores invalid base64 (%j)", (payload) => {
    const { push, onWrite } = setup();
    expect(() => push(`\x1b]52;c;${payload}\x07`)).not.toThrow();
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("drops oversized payloads and resumes scanning", () => {
    const { push, onWrite } = setup();
    push(`\x1b]52;c;${"AAAA".repeat(64 * 1024)}`);
    push("AAAA\x07");
    expect(onWrite).not.toHaveBeenCalled();
    push("\x1b]52;c;aGk=\x07");
    expect(onWrite).toHaveBeenCalledExactlyOnceWith("hi");
  });

  it("restarts an unterminated OSC when a new OSC starts", () => {
    const { push, onWrite } = setup();
    push("\x1b]52;c;aGVsbG8=\x1b");
    push("]52;c;aGk=\x07");
    expect(onWrite).toHaveBeenCalledExactlyOnceWith("hi");
  });

  it("clears partial payload and escape state on reset", () => {
    const { push, reset, onWrite } = setup();
    push("\x1b]52;c;aGVsbG8=\x1b");
    reset();
    push("\\");
    push("\x1b");
    reset();
    push("]52;c;aGVsbG8=\x07");
    expect(onWrite).not.toHaveBeenCalled();
    push("\x1b]52;c;aGk=\x07");
    expect(onWrite).toHaveBeenCalledExactlyOnceWith("hi");
  });
});
