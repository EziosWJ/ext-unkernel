// Settings & diagnostics dialog (Task 5): remote image registry with a Range +
// CORS probe, kernel memory, /data persistence, terminal font size, the reserved
// Wisp proxy field with validation, environment diagnostics and the license
// links. Edits are saved immediately through App's preference store; the only
// side effects are probeRemoteDistro() and runPreflight(), never a boot.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { autoMemoryMiB } from "unkernel/web";
import { probeRemoteDistro, type DistroProbeResult } from "../runtime/distros";
import type { KernelSnapshotState } from "../runtime/kernelController";
import { validateWispUrl } from "../runtime/network";
import {
  DEFAULT_DISTRO_ID,
  MAX_TERMINAL_FONT_SIZE,
  MIN_MEMORY_MIB,
  MIN_TERMINAL_FONT_SIZE,
  type CustomDistro,
  type Preferences,
} from "../runtime/preferences";
import type { PreflightDiagnostics } from "../runtime/preflight";
import { runPreflight } from "../runtime/preflight";
import ModalFrame from "./ModalFrame";

/** Kept in sync with package.json / manifest.json. */
const PLUGIN_VERSION = "0.1.0";
/** The pinned SDK version from package.json dependencies. */
const SDK_VERSION = "0.2.0-261128-df6d726";

export interface SettingsDialogProps {
  preferences: Preferences;
  onChange(patch: Partial<Preferences>): void;
  /** Preflight from the last boot, reused instead of running the checks again. */
  initialPreflight: PreflightDiagnostics | null;
  status: KernelSnapshotState["status"];
  onClose(): void;
}

type ProbePhase = "testing" | "ok" | "fail";

interface ProbeState {
  phase: ProbePhase;
  message: string;
}

type CheckState = "pass" | "warn" | "fail";

interface DiagnosticCheck {
  key: string;
  label: string;
  state: CheckState;
  value: string;
  detail: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

function probeSummary(result: DistroProbeResult): ProbeState {
  if (result.ok) {
    return {
      phase: "ok",
      message: `Verified ${formatBytes(result.sizeBytes)} (${result.sizeBytes.toLocaleString()} bytes) total: HTTP 206 with a readable Content-Range.`,
    };
  }
  return { phase: "fail", message: result.error };
}

/** The diagnostics list the Environment Diagnostics section renders. */
function buildChecks(preflight: PreflightDiagnostics): DiagnosticCheck[] {
  const support = preflight.support;
  const checks: DiagnosticCheck[] = [
    {
      key: "wasm",
      label: "WebAssembly",
      state: support.wasm ? "pass" : "fail",
      value: support.wasm ? "available" : "missing",
      detail: "The kernel itself runs as a WebAssembly module.",
    },
    {
      key: "bigint",
      label: "BigInt",
      state: support.bigint ? "pass" : "fail",
      value: support.bigint ? "available" : "missing",
      detail: "64-bit integer literals the kernel's JS glue relies on.",
    },
    {
      key: "jspi",
      label: "JSPI",
      state: support.jspi ? "pass" : "fail",
      value: support.jspi ? "available" : "missing",
      detail:
        "WebAssembly.Suspending / WebAssembly.promising stack switching. Hard requirement: without it the kernel cannot boot (nothing is downloaded first).",
    },
    {
      key: "secure",
      label: "Secure Context",
      state: preflight.isSecureContext ? "pass" : "warn",
      value: preflight.isSecureContext ? "yes" : "no",
      detail: preflight.isSecureContext
        ? "HTTPS or localhost; Web Locks and persistent storage work normally."
        : "A plain http:// page. Web Locks is unavailable, so the disk lock falls back to a BroadcastChannel probe; two tabs opened in the same instant may both win.",
    },
    {
      key: "coi",
      label: "Cross-Origin Isolated",
      state: preflight.crossOriginIsolated ? "pass" : "warn",
      value: preflight.crossOriginIsolated ? "yes" : "no",
      detail: preflight.crossOriginIsolated
        ? "COOP/COEP are set: SharedArrayBuffer is available."
        : "COOP/COEP are absent (the usual same-origin GoDesk iframe). SharedArrayBuffer stays unavailable; single-core mode does not need it.",
    },
    {
      key: "indexeddb",
      label: "IndexedDB",
      state: preflight.hasIndexedDB ? "pass" : "fail",
      value: preflight.hasIndexedDB ? "available" : "missing",
      detail: preflight.hasIndexedDB
        ? "Stores the persistent /data disk (database kwdisk:kwdata-v1)."
        : "No IndexedDB: the /data disk can only live in memory, and nothing persists after a stop.",
    },
  ];

  checks.push({
    key: "smp",
    label: "SMP / multi-core",
    state: preflight.smpBlocker ? "warn" : "pass",
    value: preflight.smpBlocker ? "single-core" : "available",
    detail: preflight.smpBlocker
      ? `${preflight.smpBlocker} The plugin boots with cpus: 1: SMP needs SharedArrayBuffer, and a same-origin iframe without COOP/COEP (how GoDesk embeds plugins) is not cross-origin isolated.`
      : "A worker kernel could start CPU threads here, but the plugin still boots with cpus: 1 for consistent behavior and a smaller footprint.",
  });
  return checks;
}

function isResolvableUrl(value: string): boolean {
  try {
    const base = typeof location !== "undefined" && location.href ? location.href : "http://localhost/";
    new URL(value, base);
    return true;
  } catch {
    return false;
  }
}

export default function SettingsDialog({
  preferences,
  onChange,
  initialPreflight,
  status,
  onClose,
}: SettingsDialogProps) {
  // Remote distro images
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeState>>({});

  // Runtime memory
  const suggested = useMemo(() => {
    try {
      return autoMemoryMiB();
    } catch {
      return null;
    }
  }, []);
  const [memoryDraft, setMemoryDraft] = useState(
    preferences.memoryMiB === null ? "" : String(preferences.memoryMiB),
  );
  useEffect(() => {
    setMemoryDraft(preferences.memoryMiB === null ? "" : String(preferences.memoryMiB));
  }, [preferences.memoryMiB]);

  // Wisp (kept as typed so the field never loses a trailing character)
  const [wispDraft, setWispDraft] = useState(preferences.wispUrl);

  // Diagnostics
  const [preflight, setPreflight] = useState<PreflightDiagnostics | null>(initialPreflight);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const preflightRequested = useRef(false);

  const runDiagnostics = useCallback(async () => {
    setDiagBusy(true);
    setDiagError(null);
    try {
      const report = await runPreflight();
      setPreflight(report);
    } catch (error) {
      setDiagError(errorMessage(error));
    } finally {
      setDiagBusy(false);
    }
  }, []);

  useEffect(() => {
    if (initialPreflight || preflightRequested.current) return;
    preflightRequested.current = true;
    void runDiagnostics();
  }, [initialPreflight, runDiagnostics]);

  const handleAddDistro = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanUrl = url.trim();
    const cleanDescription = description.trim();
    if (!cleanName || !cleanUrl) {
      setFormNotice(null);
      setFormError("A display name and an image URL are required.");
      return;
    }
    if (!isResolvableUrl(cleanUrl)) {
      setFormNotice(null);
      setFormError("That image URL cannot be resolved; use an absolute https:// URL or a ./relative path.");
      return;
    }
    const taken = new Set<string>([DEFAULT_DISTRO_ID, "none", ...preferences.customDistros.map((d) => d.id)]);
    let id = `custom-${Date.now().toString(36)}`;
    let suffix = 2;
    while (taken.has(id)) {
      id = `custom-${Date.now().toString(36)}-${suffix}`;
      suffix += 1;
    }
    const entry: CustomDistro = {
      id,
      name: cleanName,
      url: cleanUrl,
      ...(cleanDescription ? { description: cleanDescription } : {}),
    };
    onChange({ customDistros: [...preferences.customDistros, entry] });
    setName("");
    setUrl("");
    setDescription("");
    setFormError(null);
    setFormNotice(`Added "${cleanName}". Pick it in the Distro menu of the top bar.`);
  };

  const handleRemoveDistro = (distro: CustomDistro) => {
    const patch: Partial<Preferences> = {
      customDistros: preferences.customDistros.filter((entry) => entry.id !== distro.id),
    };
    if (preferences.selectedDistroId === distro.id) patch.selectedDistroId = DEFAULT_DISTRO_ID;
    onChange(patch);
    setProbes((current) => {
      if (!(distro.id in current)) return current;
      const next = { ...current };
      delete next[distro.id];
      return next;
    });
    setFormNotice(`Removed "${distro.name}".`);
  };

  const handleProbe = async (distro: CustomDistro) => {
    setProbes((current) => ({
      ...current,
      [distro.id]: { phase: "testing", message: "Sending Range: bytes=0-63 and checking the response…" },
    }));
    try {
      const result = await probeRemoteDistro(distro.url);
      setProbes((current) => ({ ...current, [distro.id]: probeSummary(result) }));
    } catch (error) {
      setProbes((current) => ({
        ...current,
        [distro.id]: { phase: "fail", message: `The probe failed: ${errorMessage(error)}` },
      }));
    }
  };

  const commitMemory = () => {
    if (preferences.memoryMiB === null) return;
    const parsed = Number.parseInt(memoryDraft, 10);
    if (!Number.isFinite(parsed)) {
      setMemoryDraft(String(preferences.memoryMiB));
      return;
    }
    const next = Math.max(MIN_MEMORY_MIB, Math.floor(parsed));
    onChange({ memoryMiB: next });
    setMemoryDraft(String(next));
  };

  const setAutoMemory = (auto: boolean) => {
    if (auto) {
      onChange({ memoryMiB: null });
      setMemoryDraft("");
      return;
    }
    const initial = suggested?.mib ?? 512;
    onChange({ memoryMiB: initial });
    setMemoryDraft(String(initial));
  };

  const handleWispChange = (value: string) => {
    setWispDraft(value);
    onChange({ wispUrl: value });
  };

  const wisp = validateWispUrl(wispDraft);
  const checks = preflight ? buildChecks(preflight) : [];
  const runtimeAffected =
    status === "running" || status === "booting" || status === "stopping" || status === "preflight";

  return (
    <ModalFrame
      id="dialog-settings-title"
      title="Settings & diagnostics"
      subtitle="Everything here is stored in this browser tab's localStorage — no host API, no backend."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="modal-foot-note">Changes save immediately.</span>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <section className="dialog-section" aria-labelledby="settings-distros-title">
        <h3 className="dialog-section-title" id="settings-distros-title">
          Remote Distro Images
        </h3>
        <p className="dialog-hint">
          Custom <code>.erofs</code>/<code>.ext4</code> images are read on demand with HTTP Range
          requests; they are never copied into the plugin bundle. Test a URL before booting it.
        </p>

        {preferences.customDistros.length === 0 ? (
          <p className="table-empty">No custom images yet. Add one below.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">Custom remote distro images</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Image URL</th>
                  <th scope="col" className="table-actions-head">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {preferences.customDistros.map((distro) => {
                  const probe = probes[distro.id];
                  return (
                    <Fragment key={distro.id}>
                      <tr>
                        <td>
                          <span className="table-strong">{distro.name}</span>
                          {distro.description ? (
                            <span className="table-sub">{distro.description}</span>
                          ) : null}
                        </td>
                        <td>
                          <code className="table-mono">{distro.url}</code>
                        </td>
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={probe?.phase === "testing"}
                              onClick={() => void handleProbe(distro)}
                              title="Send one 64-byte Range request and check 206 + Content-Range"
                              aria-label={`Test Range & CORS for ${distro.name}`}
                            >
                              {probe?.phase === "testing" ? "Testing…" : "Test Range & CORS"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => handleRemoveDistro(distro)}
                              aria-label={`Delete ${distro.name}`}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                      {probe ? (
                        <tr className="data-table-detail">
                          <td colSpan={3}>
                            <p
                              className={`probe-result is-${probe.phase}`}
                              role={probe.phase === "fail" ? "alert" : "status"}
                            >
                              {probe.message}
                            </p>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <form className="inline-form" onSubmit={handleAddDistro}>
          <div className="form-grid form-grid-3">
            <label className="form-field" htmlFor="settings-distro-name">
              <span className="form-field-label">Name</span>
              <input
                id="settings-distro-name"
                className="input"
                value={name}
                placeholder="Debian 13 (remote)"
                onChange={(event) => {
                  setName(event.target.value);
                  setFormError(null);
                  setFormNotice(null);
                }}
              />
            </label>
            <label className="form-field" htmlFor="settings-distro-url">
              <span className="form-field-label">Image URL</span>
              <input
                id="settings-distro-url"
                className="input input-mono"
                value={url}
                placeholder="https://example.com/debian.erofs"
                spellCheck={false}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setFormError(null);
                  setFormNotice(null);
                }}
              />
            </label>
            <label className="form-field" htmlFor="settings-distro-description">
              <span className="form-field-label">Description (optional)</span>
              <input
                id="settings-distro-description"
                className="input"
                value={description}
                placeholder="CORS + Range enabled"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          </div>
          <div className="button-row" style={{ marginTop: 8 }}>
            <button type="submit" className="btn btn-accent">
              Add image
            </button>
            {formError ? (
              <span className="form-message is-error" role="alert">
                {formError}
              </span>
            ) : formNotice ? (
              <span className="form-message is-good" role="status">
                {formNotice}
              </span>
            ) : null}
          </div>
        </form>

        <details className="details-toggle">
          <summary>CORS & HTTP Range requirements (Nginx / Caddy)</summary>
          <div className="code-hint">
            <p>
              The image host must answer <code>Range: bytes=0-63</code> with{" "}
              <code>206 Partial Content</code>, allow this page&apos;s origin, and expose the
              response headers JavaScript may read:
            </p>
            <pre>{`# nginx
add_header Access-Control-Allow-Origin "*" always;
add_header Access-Control-Expose-Headers "Content-Range, ETag, Last-Modified" always;`}</pre>
            <pre>{`# Caddy
header Access-Control-Allow-Origin "*"
header Access-Control-Expose-Headers "Content-Range, ETag, Last-Modified"`}</pre>
            <p>
              An answer of HTTP 200 means Range is ignored (an image cannot be streamed). A 206
              without a readable <code>Content-Range</code> means the header is missing from
              <code>Access-Control-Expose-Headers</code>.
            </p>
          </div>
        </details>
      </section>

      <section className="dialog-section" aria-labelledby="settings-runtime-title">
        <h3 className="dialog-section-title" id="settings-runtime-title">
          Runtime & Terminal
        </h3>

        <div className="setting-row">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={preferences.memoryMiB === null}
              onChange={(event) => setAutoMemory(event.target.checked)}
            />
            <span>Auto memory</span>
          </label>
          <label className="form-field form-field-inline" htmlFor="settings-memory">
            <span className="form-field-label">Memory (MiB)</span>
            <input
              id="settings-memory"
              className="input input-narrow"
              type="number"
              inputMode="numeric"
              min={MIN_MEMORY_MIB}
              step={64}
              value={memoryDraft}
              disabled={preferences.memoryMiB === null}
              placeholder={suggested ? String(suggested.mib) : "auto"}
              onChange={(event) => setMemoryDraft(event.target.value)}
              onBlur={commitMemory}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </label>
        </div>
        <p className="dialog-hint">
          Auto sizes the kernel to this browser{suggested ? ` (${suggested.mib} MiB here: ${suggested.why})` : ""}.
          A manual value is at least {MIN_MEMORY_MIB} MiB. {runtimeAffected ? "Applies to the next boot; the current guest keeps its memory." : ""}
        </p>

        <label className="checkbox-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={preferences.persistData}
            disabled={runtimeAffected}
            title={
              runtimeAffected
                ? "Stop the VM before changing the /data disk."
                : "Attach the IndexedDB-backed /data disk at the next boot."
            }
            onChange={(event) => onChange({ persistData: event.target.checked })}
          />
          <span>
            Persist <code>/data</code> in IndexedDB
          </span>
        </label>
        <p className="dialog-hint">
          Mounts the writable ext4 data disk at <code>/data</code>. One tab at a time may own it;
          another open plugin tab makes this instance fall back to a memory snapshot.{" "}
          {runtimeAffected
            ? "Stop the VM first: the running guest keeps the disk it booted with, so this change applies only after a stop."
            : "The choice is applied at the next boot."}
        </p>

        <label className="range-row" htmlFor="settings-font">
          <span className="form-field-label">Terminal font size</span>
          <input
            id="settings-font"
            type="range"
            min={MIN_TERMINAL_FONT_SIZE}
            max={MAX_TERMINAL_FONT_SIZE}
            step={1}
            value={preferences.terminalFontSize}
            onChange={(event) =>
              onChange({ terminalFontSize: Number.parseInt(event.target.value, 10) })
            }
          />
          <span className="range-value">{preferences.terminalFontSize}px</span>
        </label>
      </section>

      <section className="dialog-section" aria-labelledby="settings-wisp-title">
        <h3 className="dialog-section-title" id="settings-wisp-title">
          Wisp Network Proxy (Reserved)
        </h3>
        <label className="form-field" htmlFor="settings-wisp">
          <span className="form-field-label">Wisp URL</span>
          <input
            id="settings-wisp"
            className="input input-mono"
            value={wispDraft}
            placeholder="wss://proxy.example/wisp — blank keeps the guest offline"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!wisp.ok}
            onChange={(event) => handleWispChange(event.target.value)}
          />
        </label>
        {wisp.ok ? (
          wisp.url ? (
            <p className="validation is-ok">
              Valid: the guest connects through <code>{wisp.url}</code>.
            </p>
          ) : (
            <p className="validation is-ok">
              Blank: offline. The guest gets no <code>eth0</code> at all.
            </p>
          )
        ) : (
          <p className="validation is-error" role="alert">
            {wisp.error}
          </p>
        )}

        <div className="dialog-notice is-warn">
          <p>
            <strong>Privacy:</strong> a Wisp proxy can see the guest&apos;s outbound TCP
            destinations and any unencrypted HTTP payload. HTTPS inside the proxy stays
            end-to-end encrypted, but the proxy still learns which hosts are contacted.
          </p>
          <p>
            <strong>Official origin whitelist:</strong> the official{" "}
            <code>wisp.unkernel.dev</code> endpoint only accepts its own whitelisted official
            origins, not this plugin. Use a self-hosted or explicitly permitted Wisp server.
          </p>
        </div>
      </section>

      <section className="dialog-section" aria-labelledby="settings-diagnostics-title">
        <div className="dialog-section-head">
          <h3 className="dialog-section-title" id="settings-diagnostics-title">
            Environment Diagnostics
          </h3>
          <button
            type="button"
            className="btn btn-sm btn-quiet"
            disabled={diagBusy}
            onClick={() => void runDiagnostics()}
          >
            {diagBusy ? "Checking…" : "Re-check"}
          </button>
        </div>

        {diagError ? (
          <p className="dialog-error" role="alert">
            Could not run the checks: {diagError}. Nothing was downloaded; Boot will retry the
            preflight.
          </p>
        ) : null}

        {preflight ? (
          <>
            <ul className="diagnostics is-tight">
              {checks.map((check) => (
                <li key={check.key} className={`diagnostic is-${check.state}`}>
                  <span className="diagnostic-mark" aria-hidden="true">
                    {check.state === "pass" ? "✓" : check.state === "warn" ? "!" : "✕"}
                  </span>
                  <span className="diagnostic-body">
                    <span className="diagnostic-title">
                      {check.label}: {check.value}
                    </span>
                    <span className="diagnostic-detail"> {check.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            {preflight.support.problems.length > 0 ? (
              <ul className="problems">
                {preflight.support.problems.map((problem, index) => (
                  <li key={`${index}-${problem}`}>{problem}</li>
                ))}
              </ul>
            ) : null}
            <p className="dialog-hint">
              {preflight.hardwareConcurrency > 0
                ? `${preflight.hardwareConcurrency} logical CPU(s) reported by the browser; the guest still boots with cpus: 1.`
                : "The browser did not report a CPU count."}
            </p>
          </>
        ) : diagBusy ? (
          <p className="dialog-hint">
            <span className="spinner spinner-sm" aria-hidden="true" /> Checking WebAssembly, BigInt,
            JSPI and the browser storage APIs…
          </p>
        ) : (
          <p className="dialog-hint">No diagnostics yet. Use Re-check.</p>
        )}
      </section>

      <section className="dialog-section" aria-labelledby="settings-about-title">
        <h3 className="dialog-section-title" id="settings-about-title">
          About & Licenses
        </h3>
        <dl className="about-list">
          <div>
            <dt>Plugin</dt>
            <dd>
              Unkernel Linux <strong>{PLUGIN_VERSION}</strong> · <code>de.jianwang.unkernel</code>{" "}
              (<code>entry.web</code> only)
            </dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>
              Unkernel SDK <strong>{SDK_VERSION}</strong> via <code>unkernel/web</code> (MIT SDK;
              the WebAssembly kernel bundle carries Linux 7.x / BusyBox under GPL-2.0)
            </dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>
              Single-core Web Worker (<code>cpus: 1</code>), no host API, no backend, fully
              browser-local.
            </dd>
          </div>
        </dl>
        <p style={{ marginTop: 10, marginBottom: 0 }}>
          <a
            className="link"
            href="./THIRD-PARTY.md"
            target="_blank"
            rel="noopener noreferrer"
            title="Opens the third-party notices and license texts"
          >
            Third-party software & licenses (THIRD-PARTY.md)
          </a>
        </p>
      </section>
    </ModalFrame>
  );
}
