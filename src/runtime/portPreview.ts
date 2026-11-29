import type { KernelHandle } from "unkernel/web";
import { t } from "../i18n/translate";

export const MAX_PREVIEW_RESPONSE_BYTES = 2 * 1024 * 1024;

export function validateGuestPort(input: string | number): number {
  const value = typeof input === "string" ? input.trim() : input;
  const port = typeof value === "string" && !/^\d+$/.test(value) ? NaN : Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(t("ports.invalidPort"));
  }
  return port;
}

export function normalizeGuestRequestPath(input: string): string {
  const path = input.trim();
  if (/\p{Cc}/u.test(input) || /^[a-z][a-z\d+.-]*:/i.test(path)) {
    throw new Error(t("ports.invalidPath"));
  }
  return path.startsWith("/") ? path : `/${path}`;
}

export function parseRequestHeaders(raw: string): Record<string, string> {
  const headers: Array<[string, string]> = [];
  for (const [index, line] of raw.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    const name = colon < 0 ? "" : line.slice(0, colon);
    const value = line.slice(colon + 1);
    if (!/^[!#$%&'*+.^_`|~\da-z-]+$/i.test(name) || /[\x00-\x08\x0a-\x1f\x7f]/.test(value)) {
      throw new Error(t("ports.invalidHeader", { line: index + 1 }));
    }
    headers.push([name, value.trim()]);
  }
  return Object.fromEntries(headers);
}

interface GuestPortRequest {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  maxResponseBytes?: number;
}

export interface GuestPortResponse {
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
  contentType: string;
  isHtml: boolean;
  isJson: boolean;
  isText: boolean;
  bodyText: string;
  bodyBytes: number;
  truncated: boolean;
  elapsedMs: number;
}

async function readPreviewBody(response: Response, limit: number) {
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    const truncated = buffer.byteLength > limit;
    return { bytes: new Uint8Array(truncated ? buffer.slice(0, limit) : buffer), truncated };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength === 0) continue;
      const remaining = limit - size;
      if (value.byteLength > remaining) {
        if (remaining > 0) chunks.push(value.slice(0, remaining));
        size = limit;
        truncated = true;
        void reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes, truncated };
}

function decodePrintableUtf8(bytes: Uint8Array, truncated: boolean): string | undefined {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: truncated });
  } catch {
    return undefined;
  }
  return /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text) ? undefined : text;
}

export async function requestGuestPort(
  vm: Pick<KernelHandle, "fetch">,
  req: GuestPortRequest,
): Promise<GuestPortResponse> {
  const port = validateGuestPort(req.port);
  const path = normalizeGuestRequestPath(req.path);
  const limit = req.maxResponseBytes ?? MAX_PREVIEW_RESPONSE_BYTES;
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError(t("ports.invalidLimit"));
  }

  const { method, headers, signal } = req;
  const started = performance.now();
  let response: Response;
  try {
    response = await vm.fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers,
      body: method !== "GET" && method !== "HEAD" && req.body !== "" ? req.body : undefined,
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    const message = error instanceof Error ? error.message : String(error);
    if (code === "ECONNREFUSED" || /ECONNREFUSED|connection refused/i.test(message)) {
      throw new Error(t("ports.connectionRefused", { port }), { cause: error });
    }
    throw error;
  }

  const { bytes, truncated } = await readPreviewBody(response, limit);
  signal?.throwIfAborted();
  const elapsedMs = performance.now() - started;
  const contentType = response.headers.get("content-type") ?? "";
  const mime = contentType.split(";", 1)[0].trim().toLowerCase();
  const isHtml = mime === "text/html" || mime === "application/xhtml+xml";
  const isJson = mime === "application/json" || mime.endsWith("+json");
  const textualMime = mime.startsWith("text/") || isJson || mime === "application/xml" ||
    mime.endsWith("+xml") || mime === "application/javascript";
  const decoded = textualMime
    ? new TextDecoder().decode(bytes, { stream: truncated })
    : decodePrintableUtf8(bytes, truncated);

  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers],
    contentType,
    isHtml,
    isJson,
    isText: decoded !== undefined,
    bodyText: decoded ?? "",
    bodyBytes: bytes.byteLength,
    truncated,
    elapsedMs,
  };
}
