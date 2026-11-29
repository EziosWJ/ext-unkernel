export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  try {
    const clipboard = globalThis.navigator?.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Plain HTTP or browser permissions can make the Clipboard API unavailable.
  }

  if (typeof document === "undefined" || !document.body || !document.execCommand) return false;
  const previousFocus = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.readOnly = true;
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  try {
    document.body.append(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previousFocus && typeof HTMLElement !== "undefined" && previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
  }
}

export async function readTextFromClipboard(): Promise<string | null> {
  try {
    return (await globalThis.navigator?.clipboard?.readText()) ?? null;
  } catch {
    return null;
  }
}

const OSC52_COMMAND = "52;";
const OSC52_PAYLOAD_LIMIT = 256 * 1024;

export function createOsc52Parser(onWrite: (text: string) => void): {
  push(bytes: Uint8Array): void;
  reset(): void;
} {
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let state: "idle" | "command" | "selection" | "payload" = "idle";
  let escaped = false;
  let commandIndex = 0;
  let payload = "";

  const reset = () => {
    state = "idle";
    escaped = false;
    commandIndex = 0;
    payload = "";
  };

  const finish = () => {
    const base64 = payload.replace(/[\t\n\v\f\r ]/g, "");
    reset();
    if (!base64 || base64 === "?") return;

    let binary: string;
    try {
      binary = atob(base64);
    } catch {
      return;
    }
    onWrite(decoder.decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
  };

  return {
    push(bytes) {
      for (const byte of bytes) {
        if (escaped) {
          if (byte === 0x5c) { // ESC \\ (ST)
            finish();
            continue;
          }
          reset();
          if (byte === 0x5d) { // ESC ] starts a new OSC.
            state = "command";
            continue;
          }
        }

        if (byte === 0x1b) {
          escaped = true;
        } else if (byte === 0x07) {
          finish();
        } else if (state === "command") {
          if (byte !== OSC52_COMMAND.charCodeAt(commandIndex)) reset();
          else if (++commandIndex === OSC52_COMMAND.length) state = "selection";
        } else if (state === "selection") {
          if (byte === 0x3b) state = "payload";
        } else if (state === "payload") {
          if (payload.length === OSC52_PAYLOAD_LIMIT) reset();
          else payload += String.fromCharCode(byte);
        }
      }
    },
    reset,
  };
}
