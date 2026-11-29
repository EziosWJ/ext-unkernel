import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import {
  parseRequestHeaders,
  requestGuestPort,
  validateGuestPort,
  type GuestPortResponse,
} from "../runtime/portPreview";
import ModalFrame from "./ModalFrame";

interface PortPreviewDialogProps {
  vm: KernelHandle | null;
  onClose(): void;
}

const METHODS = ["GET", "POST", "PUT", "DELETE", "HEAD"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function formatBody(response: GuestPortResponse | null): string {
  if (!response) return "";
  if (response.isJson) {
    try {
      return JSON.stringify(JSON.parse(response.bodyText), null, 2);
    } catch {
      return response.bodyText;
    }
  }
  return response.bodyText;
}

function PortPreviewRequest({ vm }: { vm: KernelHandle }) {
  const { t } = useI18n();
  const [port, setPort] = useState("8000");
  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("/");
  const [headers, setHeaders] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<GuestPortResponse | null>(null);
  const [view, setView] = useState<"body" | "html">("body");
  const request = useRef<AbortController | null>(null);
  const bodyText = useMemo(() => formatBody(response), [response]);
  const acceptsBody = method !== "GET" && method !== "HEAD";

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    setResponse(null);
    setView("body");
    try {
      const result = await requestGuestPort(vm, {
        port: validateGuestPort(port),
        method,
        path,
        headers: parseRequestHeaders(headers),
        body,
        signal: controller.signal,
      });
      if (request.current === controller) setResponse(result);
    } catch (error) {
      if (request.current === controller) {
        const detail = error instanceof Error ? error.message : String(error);
        setError(t("ports.requestFailed", { detail }));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setPending(false);
  }

  const statusTone = !response ? "" :
    response.status >= 400 ? "tag-error" :
    response.status >= 300 ? "tag-accent" :
    response.status >= 200 ? "tag-good" : "";

  return (
    <div className="port-preview">
      <form className="port-preview-form" noValidate onSubmit={send}>
        <div className="port-preview-bar">
          <label className="form-field">
            <span>{t("ports.port")}</span>
            <input
              className="input input-mono"
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(event) => setPort(event.target.value)}
            />
          </label>
          <label className="form-field">
            <span>{t("ports.method")}</span>
            <select className="select" value={method} onChange={(event) => setMethod(event.target.value)}>
              {METHODS.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="form-field port-preview-path">
            <span>{t("ports.path")}</span>
            <input
              className="input input-mono"
              value={path}
              onChange={(event) => setPath(event.target.value)}
            />
          </label>
          {pending ? (
            <button key="cancel" className="btn" type="button" onClick={cancel}>{t("common.cancel")}</button>
          ) : (
            <button key="send" className="btn btn-primary" type="submit">{t("ports.send")}</button>
          )}
        </div>
        <details className="port-preview-details">
          <summary id="port-request-headers">{t("ports.requestHeaders")}</summary>
          <textarea
            className="input input-mono"
            aria-labelledby="port-request-headers"
            aria-describedby="port-request-headers-hint"
            rows={3}
            value={headers}
            onChange={(event) => setHeaders(event.target.value)}
          />
          <p className="dialog-hint" id="port-request-headers-hint">{t("ports.requestHeadersHint")}</p>
        </details>
        <details className="port-preview-details">
          <summary id="port-request-body">{t("ports.requestBody")}</summary>
          <textarea
            className="input input-mono"
            aria-labelledby="port-request-body"
            aria-describedby={acceptsBody ? undefined : "port-request-body-hint"}
            rows={4}
            value={body}
            disabled={!acceptsBody}
            onChange={(event) => setBody(event.target.value)}
          />
          {!acceptsBody && (
            <p className="dialog-hint" id="port-request-body-hint">{t("ports.bodyDisabled", { method })}</p>
          )}
        </details>
      </form>

      {error && <p className="dialog-error" role="alert">{error}</p>}
      {pending && <p className="dialog-note" role="status">{t("ports.sending")}</p>}
      {response && (
        <section className="port-preview-response dialog-section" aria-label={t("ports.response")}>
          <div className="port-preview-response-meta" role="status">
            <span className={`tag ${statusTone}`}>{`${response.status} ${response.statusText}`.trim()}</span>
            <span>{t("ports.elapsed", { ms: Math.round(response.elapsedMs) })}</span>
            <span>{formatBytes(response.bodyBytes)}</span>
            {response.truncated && <span className="tag tag-warn">{t("ports.truncated")}</span>}
          </div>
          <details className="port-preview-details">
            <summary>{t("ports.responseHeaders")}</summary>
            {response.headers.length ? (
              <div className="data-table-wrap">
                <table className="data-table" aria-label={t("ports.responseHeaders")}>
                  <thead>
                    <tr><th scope="col">{t("common.name")}</th><th scope="col">{t("ports.headerValue")}</th></tr>
                  </thead>
                  <tbody>
                    {response.headers.map(([name, value], index) => (
                      <tr key={`${name}-${index}`}><td className="table-mono">{name}</td><td className="table-mono">{value}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="dialog-hint">{t("ports.noHeaders")}</p>}
          </details>
          <div className="port-preview-tabs button-row" role="group" aria-label={t("ports.responseView")}>
            <button type="button" className="btn" aria-pressed={view === "body"} onClick={() => setView("body")}>
              {t("ports.bodyView")}
            </button>
            <button type="button" className="btn" aria-pressed={view === "html"} disabled={!response.isHtml} onClick={() => setView("html")}>
              {t("ports.htmlView")}
            </button>
          </div>
          {view === "html" ? (
            <iframe className="port-preview-frame" sandbox="" srcDoc={response.bodyText} title={t("ports.htmlView")} />
          ) : response.bodyBytes === 0 ? (
            <p className="dialog-note">{t("ports.emptyBody")}</p>
          ) : response.isText ? (
            <pre className="port-preview-body" tabIndex={0}>{bodyText}</pre>
          ) : (
            <p className="dialog-note">{t("ports.binaryBody", { size: formatBytes(response.bodyBytes) })}</p>
          )}
        </section>
      )}
    </div>
  );
}

export default function PortPreviewDialog({ vm, onClose }: PortPreviewDialogProps) {
  const { t } = useI18n();
  return (
    <ModalFrame id="port-preview-title" title={t("ports.title")} size="lg" onClose={onClose} subtitle={vm ? t("ports.subtitle") : undefined}>
      {vm ? <PortPreviewRequest vm={vm} /> : <p className="dialog-note">{t("ports.needsVm")}</p>}
    </ModalFrame>
  );
}
