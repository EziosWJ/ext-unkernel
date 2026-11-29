// Settings & diagnostics dialog (Task 5): remote image registry with a Range +
// CORS probe, kernel memory, /data persistence, terminal font size, the reserved
// Wisp proxy field with validation, environment diagnostics and the license
// links. Edits are saved immediately through App's preference store; the only
// side effects are probeRemoteDistro() and runPreflight(), never a boot.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { autoMemoryMiB } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import type { LanguagePreference } from "../i18n/language";
import type { TFunction } from "../i18n/translate";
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

function probeSummary(result: DistroProbeResult, t: TFunction): ProbeState {
  if (result.ok) {
    return {
      phase: "ok",
      message: t("settings.distros.probeVerified", {
        size: formatBytes(result.sizeBytes),
        bytes: result.sizeBytes.toLocaleString(),
      }),
    };
  }
  return { phase: "fail", message: result.error };
}

/** The diagnostics list the Environment Diagnostics section renders. */
function buildChecks(preflight: PreflightDiagnostics, t: TFunction): DiagnosticCheck[] {
  const support = preflight.support;
  const checks: DiagnosticCheck[] = [
    {
      key: "wasm",
      label: "WebAssembly",
      state: support.wasm ? "pass" : "fail",
      value: support.wasm ? t("common.available") : t("common.missing"),
      detail: t("settings.diag.wasmDetail"),
    },
    {
      key: "bigint",
      label: "BigInt",
      state: support.bigint ? "pass" : "fail",
      value: support.bigint ? t("common.available") : t("common.missing"),
      detail: t("settings.diag.bigintDetail"),
    },
    {
      key: "jspi",
      label: "JSPI",
      state: support.jspi ? "pass" : "fail",
      value: support.jspi ? t("common.available") : t("common.missing"),
      detail: t("settings.diag.jspiDetail"),
    },
    {
      key: "secure",
      label: t("settings.diag.secureLabel"),
      state: preflight.isSecureContext ? "pass" : "warn",
      value: preflight.isSecureContext ? t("common.yes") : t("common.no"),
      detail: preflight.isSecureContext
        ? t("settings.diag.secureDetailYes")
        : t("settings.diag.secureDetailNo"),
    },
    {
      key: "coi",
      label: t("settings.diag.coiLabel"),
      state: preflight.crossOriginIsolated ? "pass" : "warn",
      value: preflight.crossOriginIsolated ? t("common.yes") : t("common.no"),
      detail: preflight.crossOriginIsolated
        ? t("settings.diag.coiDetailYes")
        : t("settings.diag.coiDetailNo"),
    },
    {
      key: "indexeddb",
      label: "IndexedDB",
      state: preflight.hasIndexedDB ? "pass" : "fail",
      value: preflight.hasIndexedDB ? t("common.available") : t("common.missing"),
      detail: preflight.hasIndexedDB
        ? t("settings.diag.indexeddbDetailYes")
        : t("settings.diag.indexeddbDetailNo"),
    },
  ];

  checks.push({
    key: "smp",
    label: t("settings.diag.smpLabel"),
    state: preflight.smpBlocker ? "warn" : "pass",
    value: preflight.smpBlocker
      ? t("settings.diag.smpValueBlocked")
      : t("common.available"),
    detail: preflight.smpBlocker
      ? t("settings.diag.smpDetailBlocked", { reason: preflight.smpBlocker })
      : t("settings.diag.smpDetailOk"),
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
  const { t } = useI18n();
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
      setFormError(t("settings.distros.required"));
      return;
    }
    if (!isResolvableUrl(cleanUrl)) {
      setFormNotice(null);
      setFormError(t("settings.distros.badUrl"));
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
    setFormNotice(t("settings.distros.added", { name: cleanName }));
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
    setFormNotice(t("settings.distros.removed", { name: distro.name }));
  };

  const handleProbe = async (distro: CustomDistro) => {
    setProbes((current) => ({
      ...current,
      [distro.id]: { phase: "testing", message: t("settings.distros.probeSending") },
    }));
    try {
      const result = await probeRemoteDistro(distro.url);
      setProbes((current) => ({ ...current, [distro.id]: probeSummary(result, t) }));
    } catch (error) {
      setProbes((current) => ({
        ...current,
        [distro.id]: {
          phase: "fail",
          message: t("settings.distros.probeFailed", { detail: errorMessage(error) }),
        },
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
  const checks = preflight ? buildChecks(preflight, t) : [];
  const runtimeAffected =
    status === "running" || status === "booting" || status === "stopping" || status === "preflight";

  return (
    <ModalFrame
      id="dialog-settings-title"
      title={t("settings.title")}
      subtitle={t("settings.subtitle")}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="modal-foot-note">{t("settings.footNote")}</span>
          <button type="button" className="btn" onClick={onClose}>
            {t("common.close")}
          </button>
        </>
      }
    >
      <section className="dialog-section" aria-labelledby="settings-language-title">
        <h3 className="dialog-section-title" id="settings-language-title">
          {t("settings.language.title")}
        </h3>
        <label className="form-field" htmlFor="settings-language">
          <span className="form-field-label">{t("settings.language.label")}</span>
          <select
            id="settings-language"
            className="select"
            value={preferences.language}
            aria-label={t("settings.language.label")}
            onChange={(event) =>
              onChange({ language: event.target.value as LanguagePreference })
            }
          >
            <option value="auto">{t("settings.language.auto")}</option>
            <option value="zh-CN">{t("settings.language.zh")}</option>
            <option value="en">{t("settings.language.en")}</option>
          </select>
        </label>
        <p className="dialog-hint">{t("settings.language.hint")}</p>
      </section>

      <section className="dialog-section" aria-labelledby="settings-distros-title">
        <h3 className="dialog-section-title" id="settings-distros-title">
          {t("settings.distros.title")}
        </h3>
        <p className="dialog-hint">{t("settings.distros.hint")}</p>

        {preferences.customDistros.length === 0 ? (
          <p className="table-empty">{t("settings.distros.empty")}</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">{t("settings.distros.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("settings.distros.nameCol")}</th>
                  <th scope="col">{t("settings.distros.urlCol")}</th>
                  <th scope="col" className="table-actions-head">
                    {t("settings.distros.actionsCol")}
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
                              title={t("settings.distros.testTitle")}
                              aria-label={t("settings.distros.testAria", {
                                name: distro.name,
                              })}
                            >
                              {probe?.phase === "testing"
                                ? t("settings.distros.testing")
                                : t("settings.distros.test")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => handleRemoveDistro(distro)}
                              aria-label={t("settings.distros.deleteAria", {
                                name: distro.name,
                              })}
                            >
                              {t("settings.distros.delete")}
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
              <span className="form-field-label">{t("settings.distros.formName")}</span>
              <input
                id="settings-distro-name"
                className="input"
                value={name}
                placeholder={t("settings.distros.namePlaceholder")}
                onChange={(event) => {
                  setName(event.target.value);
                  setFormError(null);
                  setFormNotice(null);
                }}
              />
            </label>
            <label className="form-field" htmlFor="settings-distro-url">
              <span className="form-field-label">{t("settings.distros.formUrl")}</span>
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
              <span className="form-field-label">{t("settings.distros.description")}</span>
              <input
                id="settings-distro-description"
                className="input"
                value={description}
                placeholder={t("settings.distros.descriptionPlaceholder")}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          </div>
          <div className="button-row" style={{ marginTop: 8 }}>
            <button type="submit" className="btn btn-accent">
              {t("settings.distros.add")}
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
          <summary>{t("settings.distros.corsSummary")}</summary>
          <div className="code-hint">
            <p>{t("settings.distros.corsP1")}</p>
            <pre>{`# nginx
add_header Access-Control-Allow-Origin "*" always;
add_header Access-Control-Expose-Headers "Content-Range, ETag, Last-Modified" always;`}</pre>
            <pre>{`# Caddy
header Access-Control-Allow-Origin "*"
header Access-Control-Expose-Headers "Content-Range, ETag, Last-Modified"`}</pre>
            <p>{t("settings.distros.corsP2")}</p>
          </div>
        </details>
      </section>

      <section className="dialog-section" aria-labelledby="settings-runtime-title">
        <h3 className="dialog-section-title" id="settings-runtime-title">
          {t("settings.runtime.title")}
        </h3>

        <div className="setting-row">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={preferences.memoryMiB === null}
              onChange={(event) => setAutoMemory(event.target.checked)}
            />
            <span>{t("settings.runtime.autoMemory")}</span>
          </label>
          <label className="form-field form-field-inline" htmlFor="settings-memory">
            <span className="form-field-label">{t("settings.runtime.memoryLabel")}</span>
            <input
              id="settings-memory"
              className="input input-narrow"
              type="number"
              inputMode="numeric"
              min={MIN_MEMORY_MIB}
              step={64}
              value={memoryDraft}
              disabled={preferences.memoryMiB === null}
              placeholder={
                suggested
                  ? String(suggested.mib)
                  : t("settings.runtime.memoryPlaceholder")
              }
              onChange={(event) => setMemoryDraft(event.target.value)}
              onBlur={commitMemory}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </label>
        </div>
        <p className="dialog-hint">
          {t("settings.runtime.memoryHint", {
            suggestion: suggested
              ? t("settings.runtime.memorySuggestion", {
                  mib: suggested.mib,
                  why: suggested.why,
                })
              : "",
            min: MIN_MEMORY_MIB,
          })}{" "}
          {runtimeAffected ? t("settings.runtime.memoryAffected") : ""}
        </p>

        <label className="checkbox-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={preferences.persistData}
            disabled={runtimeAffected}
            title={
              runtimeAffected
                ? t("settings.runtime.persistTitleLocked")
                : t("settings.runtime.persistTitle")
            }
            onChange={(event) => onChange({ persistData: event.target.checked })}
          />
          <span>{t("settings.runtime.persistLabel")}</span>
        </label>
        <p className="dialog-hint">
          {runtimeAffected
            ? t("settings.runtime.persistHintLocked")
            : t("settings.runtime.persistHint")}
        </p>

        <label className="range-row" htmlFor="settings-font">
          <span className="form-field-label">{t("settings.runtime.font")}</span>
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
        <label className="range-row" htmlFor="settings-renderer">
          <span className="form-field-label">{t("settings.runtime.renderer")}</span>
          <select
            id="settings-renderer"
            className="input"
            value={preferences.terminalRenderer}
            aria-describedby="settings-renderer-hint"
            onChange={(event) =>
              onChange({ terminalRenderer: event.target.value === "webgl" ? "webgl" : "dom" })
            }
          >
            <option value="dom">{t("settings.runtime.rendererDom")}</option>
            <option value="webgl">{t("settings.runtime.rendererWebgl")}</option>
          </select>
        </label>
        <p className="dialog-hint" id="settings-renderer-hint">
          {t("settings.runtime.rendererHint")}
        </p>
      </section>

      <section className="dialog-section" aria-labelledby="settings-wisp-title">
        <h3 className="dialog-section-title" id="settings-wisp-title">
          {t("settings.wisp.title")}
        </h3>
        <label className="form-field" htmlFor="settings-wisp">
          <span className="form-field-label">{t("settings.wisp.label")}</span>
          <input
            id="settings-wisp"
            className="input input-mono"
            value={wispDraft}
            placeholder={t("settings.wisp.placeholder")}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!wisp.ok}
            onChange={(event) => handleWispChange(event.target.value)}
          />
        </label>
        {wisp.ok ? (
          wisp.url ? (
            <p className="validation is-ok">
              {t("settings.wisp.valid", { url: wisp.url })}
            </p>
          ) : (
            <p className="validation is-ok">{t("settings.wisp.blank")}</p>
          )
        ) : (
          <p className="validation is-error" role="alert">
            {wisp.error}
          </p>
        )}

        <div className="dialog-notice is-warn">
          <p>
            <strong>{t("settings.wisp.privacyTitle")}</strong>{" "}
            {t("settings.wisp.privacy")}
          </p>
          <p>
            <strong>{t("settings.wisp.whitelistTitle")}</strong>{" "}
            {t("settings.wisp.whitelist")}
          </p>
        </div>
      </section>

      <section className="dialog-section" aria-labelledby="settings-diagnostics-title">
        <div className="dialog-section-head">
          <h3 className="dialog-section-title" id="settings-diagnostics-title">
            {t("settings.diag.title")}
          </h3>
          <button
            type="button"
            className="btn btn-sm btn-quiet"
            disabled={diagBusy}
            onClick={() => void runDiagnostics()}
          >
            {diagBusy ? t("settings.diag.checking") : t("settings.diag.recheck")}
          </button>
        </div>

        {diagError ? (
          <p className="dialog-error" role="alert">
            {t("settings.diag.error", { detail: diagError })}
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
                ? t("settings.diag.cpuCount", {
                    count: preflight.hardwareConcurrency,
                  })
                : t("settings.diag.cpuUnknown")}
            </p>
          </>
        ) : diagBusy ? (
          <p className="dialog-hint">
            <span className="spinner spinner-sm" aria-hidden="true" />{" "}
            {t("settings.diag.loading")}
          </p>
        ) : (
          <p className="dialog-hint">{t("settings.diag.none")}</p>
        )}
      </section>

      <section className="dialog-section" aria-labelledby="settings-about-title">
        <h3 className="dialog-section-title" id="settings-about-title">
          {t("settings.about.title")}
        </h3>
        <dl className="about-list">
          <div>
            <dt>{t("settings.about.plugin")}</dt>
            <dd>{t("settings.about.pluginDesc", { version: PLUGIN_VERSION })}</dd>
          </div>
          <div>
            <dt>{t("settings.about.runtime")}</dt>
            <dd>{t("settings.about.runtimeDesc", { sdk: SDK_VERSION })}</dd>
          </div>
          <div>
            <dt>{t("settings.about.mode")}</dt>
            <dd>{t("settings.about.modeDesc")}</dd>
          </div>
        </dl>
        <p style={{ marginTop: 10, marginBottom: 0 }}>
          <a
            className="link"
            href="./THIRD-PARTY.md"
            target="_blank"
            rel="noopener noreferrer"
            title={t("settings.about.thirdPartyTitle")}
          >
            {t("settings.about.thirdParty")}
          </a>
        </p>
      </section>
    </ModalFrame>
  );
}
