// Guest port HTTP preview side panel: compact two-row request bar for narrow
// sidebars plus optional xl modal preview for large JSON or sandboxed HTML.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import {
  parseRequestHeaders,
  requestGuestPort,
  validateGuestPort,
  type GuestPortResponse,
} from "../runtime/portPreview";
import { GlobeIcon, MaximizeIcon, MinimizeIcon, PlayIcon } from "./Icons";
import ModalFrame from "./ModalFrame";

export interface PortPreviewPanelProps {
  vm: KernelHandle | null;
  onBoot(): void;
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
  const [expanded, setExpanded] = useState(false);
  const request = useRef<AbortController | null>(null);
  const bodyText = useMemo(() => formatBody(response), [response]);
  const acceptsBody = method !== "GET" && method !== "HEAD";

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!expanded) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [expanded]);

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
    } catch (err) {
      if (request.current === controller) {
        const detail = err instanceof Error ? err.message : String(err);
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

  const statusTone = !response
    ? ""
    : response.status >= 400
      ? "tag-error"
      : response.status >= 300
        ? "tag-accent"
        : response.status >= 200
          ? "tag-good"
          : "";

  const renderResponseContent = (inModal: boolean) => {
    if (!response) return null;
    if (view === "html") {
      return (
        <iframe
          className={`port-preview-frame${inModal ? " is-expanded" : ""}`}
          sandbox=""
          srcDoc={response.bodyText}
          title={t("ports.htmlView")}
        />
      );
    }
    if (response.bodyBytes === 0) {
      return <p className="dialog-note">{t("ports.emptyBody")}</p>;
    }
    if (response.isText) {
      return (
        <pre className={`port-preview-body${inModal ? " is-expanded" : ""}`} tabIndex={0}>
          {bodyText}
        </pre>
      );
    }
    return (
      <p className="dialog-note">
        {t("ports.binaryBody", { size: formatBytes(response.bodyBytes) })}
      </p>
    );
  };

  return (
    <div className="port-preview">
      <p className="panel-hint">{t("ports.subtitle")}</p>

      <form className="port-preview-form" noValidate onSubmit={send}>
        <div className="port-preview-row">
          <label className="form-field port-field-method">
            <span className="visually-hidden">{t("ports.method")}</span>
            <select
              className="select"
              aria-label={t("ports.method")}
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {METHODS.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <label className="form-field port-field-port">
            <span className="visually-hidden">{t("ports.port")}</span>
            <input
              className="input input-mono"
              type="number"
              aria-label={t("ports.port")}
              min={1}
              max={65535}
              value={port}
              onChange={(event) => setPort(event.target.value)}
            />
          </label>
          {pending ? (
            <button key="cancel" className="btn btn-sm" type="button" onClick={cancel}>
              {t("common.cancel")}
            </button>
          ) : (
            <button key="send" className="btn btn-sm btn-primary" type="submit">
              {t("ports.send")}
            </button>
          )}
        </div>

        <label className="form-field port-preview-path">
          <span className="visually-hidden">{t("ports.path")}</span>
          <input
            className="input input-mono"
            aria-label={t("ports.path")}
            placeholder="/"
            value={path}
            onChange={(event) => setPath(event.target.value)}
          />
        </label>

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
          <p className="panel-hint" id="port-request-headers-hint">
            {t("ports.requestHeadersHint")}
          </p>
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
          {!acceptsBody ? (
            <p className="panel-hint" id="port-request-body-hint">
              {t("ports.bodyDisabled", { method })}
            </p>
          ) : null}
        </details>
      </form>

      {error ? (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      ) : null}
      {pending ? (
        <p className="dialog-note" role="status">
          {t("ports.sending")}
        </p>
      ) : null}

      {response ? (
        <section className="port-preview-response panel-section" aria-label={t("ports.response")}>
          <div className="port-preview-response-meta" role="status">
            <span className={`tag ${statusTone}`}>
              {`${response.status} ${response.statusText}`.trim()}
            </span>
            <span>{t("ports.elapsed", { ms: Math.round(response.elapsedMs) })}</span>
            <span>{formatBytes(response.bodyBytes)}</span>
            {response.truncated ? (
              <span className="tag tag-warn">{t("ports.truncated")}</span>
            ) : null}
          </div>

          <details className="port-preview-details">
            <summary>{t("ports.responseHeaders")}</summary>
            {response.headers.length ? (
              <div className="data-table-wrap">
                <table className="data-table" aria-label={t("ports.responseHeaders")}>
                  <thead>
                    <tr>
                      <th scope="col">{t("common.name")}</th>
                      <th scope="col">{t("ports.headerValue")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {response.headers.map(([name, value], index) => (
                      <tr key={`${name}-${index}`}>
                        <td className="table-mono">{name}</td>
                        <td className="table-mono">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="panel-hint">{t("ports.noHeaders")}</p>
            )}
          </details>

          <div className="port-preview-viewbar">
            <div className="button-row" role="group" aria-label={t("ports.responseView")}>
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={view === "body"}
                onClick={() => setView("body")}
              >
                {t("ports.bodyView")}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={view === "html"}
                disabled={!response.isHtml}
                onClick={() => setView("html")}
              >
                {t("ports.htmlView")}
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              aria-label={t("ports.expand")}
              title={t("ports.expand")}
              onClick={() => setExpanded(true)}
            >
              <MaximizeIcon size={13} />
            </button>
          </div>

          {renderResponseContent(false)}
        </section>
      ) : null}

      {expanded && response && typeof document !== "undefined"
        ? createPortal(
            <ModalFrame
              id="modal-port-preview-title"
              title={`${method} 127.0.0.1:${port}${path}`}
              subtitle={`${response.status} ${response.statusText}`.trim()}
              size="xl"
              className="modal-port-preview"
              headerActions={
                <div className="button-row">
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-pressed={view === "body"}
                    onClick={() => setView("body")}
                  >
                    {t("ports.bodyView")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-pressed={view === "html"}
                    disabled={!response.isHtml}
                    onClick={() => setView("html")}
                  >
                    {t("ports.htmlView")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setExpanded(false)}
                  >
                    <MinimizeIcon size={13} />
                    <span>{t("ports.collapse")}</span>
                  </button>
                </div>
              }
              onClose={() => setExpanded(false)}
            >
              {renderResponseContent(true)}
            </ModalFrame>,
            document.body,
          )
        : null}
    </div>
  );
}

export default function PortPreviewPanel({ vm, onBoot }: PortPreviewPanelProps) {
  const { t } = useI18n();

  if (!vm) {
    return (
      <div className="panel-empty-state">
        <span className="panel-empty-icon" aria-hidden="true">
          <GlobeIcon size={28} />
        </span>
        <strong className="panel-empty-title">{t("ports.title")}</strong>
        <p className="panel-empty-desc">{t("ports.needsVm")}</p>
        <button type="button" className="btn btn-sm btn-primary" onClick={onBoot}>
          <PlayIcon size={13} />
          <span>{t("ports.bootNow")}</span>
        </button>
      </div>
    );
  }

  return <PortPreviewRequest vm={vm} />;
}
