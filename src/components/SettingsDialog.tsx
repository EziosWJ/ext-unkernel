// Dual-column settings & diagnostics dialog with 5 deep-linkable categories:
// General & Terminal, Distro Images, Network & Routes, Diagnostics, and About.
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { autoMemoryMiB } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import type { LanguagePreference } from "../i18n/language";
import type { TFunction } from "../i18n/translate";
import {
  BUILTIN_DISTROS,
  fetchDistroIndex,
  probeRemoteDistro,
  type DistroIndexResult,
  type DistroProbeResult,
} from "../runtime/distros";
import type { KernelSnapshotState } from "../runtime/kernelController";
import {
  probeWispServer,
  validateFetchRoutes,
  validateWispUrl,
  type WispProbeResult,
} from "../runtime/network";
import {
  DEFAULT_DISTRO_ID,
  MAX_TERMINAL_FONT_SIZE,
  MIN_MEMORY_MIB,
  MIN_TERMINAL_FONT_SIZE,
  type CustomDistro,
  type FetchRouteEntry,
  type Preferences,
} from "../runtime/preferences";
import { runPreflight, type PreflightDiagnostics } from "../runtime/preflight";
import {
  CheckIcon,
  CloseIcon,
  CpuIcon,
  GlobeIcon,
  HardDriveIcon,
  InfoIcon,
  SlidersIcon,
} from "./Icons";
import ModalFrame from "./ModalFrame";

export type SettingsTab = "general" | "distros" | "network" | "diagnostics" | "about";

/** Kept in sync with package.json / manifest.json. */
const PLUGIN_VERSION = "0.1.0";
/** The pinned SDK version from package.json dependencies. */
const SDK_VERSION = "0.2.0-261128-df6d726";

export interface SettingsDialogProps {
  preferences: Preferences;
  onChange(patch: Partial<Preferences>): void;
  /** Preflight from mount or the last boot, reused instead of re-running immediately. */
  initialPreflight: PreflightDiagnostics | null;
  status: KernelSnapshotState["status"];
  activeTab: SettingsTab;
  onSelectTab(tab: SettingsTab): void;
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
    const base =
      typeof location !== "undefined" && location.href ? location.href : "http://localhost/";
    new URL(value, base);
    return true;
  } catch {
    return false;
  }
}

type DistroFields = Omit<CustomDistro, "id">;

function appendCustomDistros(current: CustomDistro[], additions: DistroFields[]): CustomDistro[] {
  const taken = new Set(current.map((distro) => distro.id));
  const baseId = `custom-${Date.now().toString(36)}`;
  let id = baseId;
  let suffix = 2;
  const entries = additions.map((fields) => {
    while (taken.has(id)) id = `${baseId}-${suffix++}`;
    taken.add(id);
    return { id, ...fields };
  });
  return [...current, ...entries];
}

function DistroForm({
  distro,
  onSave,
  onCancel,
  notice,
  onClearNotice,
}: {
  distro?: CustomDistro;
  onSave(fields: DistroFields): void;
  onCancel?(): void;
  notice?: string | null;
  onClearNotice?(): void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(distro?.name ?? "");
  const [url, setUrl] = useState(distro?.url ?? "");
  const [description, setDescription] = useState(distro?.description ?? "");
  const [error, setError] = useState<string | null>(null);

  const clearFeedback = () => {
    setError(null);
    onClearNotice?.();
  };

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanUrl = url.trim();
    const cleanDescription = description.trim();
    onClearNotice?.();
    if (!cleanName || !cleanUrl) {
      setError(t("settings.distros.required"));
      return;
    }
    if (!isResolvableUrl(cleanUrl)) {
      setError(t("settings.distros.badUrl"));
      return;
    }
    onSave({
      name: cleanName,
      url: cleanUrl,
      ...(cleanDescription ? { description: cleanDescription } : {}),
    });
    setError(null);
    if (!distro) {
      setName("");
      setUrl("");
      setDescription("");
    }
  };

  return (
    <form className={distro ? "distro-edit-form" : "inline-form"} onSubmit={handleSave}>
      <div className="form-grid form-grid-3">
        <label className="form-field">
          <span className="form-field-label">{t("settings.distros.formName")}</span>
          <input
            className="input"
            value={name}
            placeholder={t("settings.distros.namePlaceholder")}
            onChange={(event) => {
              setName(event.target.value);
              clearFeedback();
            }}
          />
        </label>
        <label className="form-field">
          <span className="form-field-label">{t("settings.distros.formUrl")}</span>
          <input
            className="input input-mono"
            value={url}
            placeholder="https://example.com/debian.erofs"
            spellCheck={false}
            onChange={(event) => {
              setUrl(event.target.value);
              clearFeedback();
            }}
          />
        </label>
        <label className="form-field">
          <span className="form-field-label">{t("settings.distros.description")}</span>
          <input
            className="input"
            value={description}
            placeholder={t("settings.distros.descriptionPlaceholder")}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
      </div>
      <div className="button-row" style={{ marginTop: 8 }}>
        <button type="submit" className="btn btn-sm btn-primary">
          {t(distro ? "settings.distros.save" : "settings.distros.add")}
        </button>
        {onCancel ? (
          <button type="button" className="btn btn-sm" onClick={onCancel}>
            {t("common.cancel")}
          </button>
        ) : null}
        {error ? (
          <span className="form-message is-error" role="alert">
            {error}
          </span>
        ) : null}
        {notice ? (
          <span className="form-message is-good" role="status">
            {notice}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function DistroMirrorImport({
  distros,
  onImport,
}: {
  distros: CustomDistro[];
  onImport(entries: DistroFields[]): void;
}) {
  const { t } = useI18n();
  const [mirrorUrl, setMirrorUrl] = useState("");
  const [fetching, setFetching] = useState(false);
  const [result, setResult] = useState<DistroIndexResult | null>(null);
  const [unchecked, setUnchecked] = useState<Set<number>>(new Set());
  const [importedCount, setImportedCount] = useState<number | null>(null);

  const addedUrls = new Set(distros.map((distro) => distro.url));
  const candidates = (result?.ok ? result.entries : []).map((entry, index) => {
    const alreadyAdded = addedUrls.has(entry.url);
    return { ...entry, alreadyAdded, checked: !alreadyAdded && !unchecked.has(index) };
  });

  const handleFetchIndex = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fetching) return;
    setFetching(true);
    setResult(null);
    setUnchecked(new Set());
    setImportedCount(null);
    try {
      setResult(await fetchDistroIndex(mirrorUrl));
    } finally {
      setFetching(false);
    }
  };

  const handleImport = () => {
    const seen = new Set(addedUrls);
    const entries: DistroFields[] = [];
    for (const candidate of candidates) {
      if (!candidate.checked || seen.has(candidate.url)) continue;
      entries.push({ name: candidate.name, url: candidate.url });
      seen.add(candidate.url);
    }
    if (!entries.length) return;
    onImport(entries);
    setImportedCount(entries.length);
  };

  return (
    <section className="inline-form" aria-labelledby="settings-distro-mirror-title">
      <h4 className="dialog-section-title" id="settings-distro-mirror-title">
        {t("settings.distros.mirrorTitle")}
      </h4>
      <form className="distro-mirror-form" onSubmit={handleFetchIndex}>
        <label className="form-field">
          <span className="form-field-label">{t("settings.distros.mirrorUrl")}</span>
          <input
            className="input input-mono"
            value={mirrorUrl}
            placeholder="https://mirror.example.com/v0.2/"
            spellCheck={false}
            disabled={fetching}
            onChange={(event) => {
              setMirrorUrl(event.target.value);
              setResult(null);
              setImportedCount(null);
            }}
          />
        </label>
        <button type="submit" className="btn btn-sm" disabled={fetching}>
          {t(fetching ? "settings.distros.fetchingIndex" : "settings.distros.fetchIndex")}
        </button>
      </form>
      {result && !result.ok ? (
        <p className="validation is-error" role="alert">
          {result.error}
        </p>
      ) : null}
      {candidates.length > 0 ? (
        <>
          <ul className="data-table-wrap distro-mirror-list">
            {candidates.map((candidate, index) => (
              <li key={index}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={candidate.checked}
                    disabled={candidate.alreadyAdded}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setUnchecked((current) => {
                        const next = new Set(current);
                        if (checked) next.delete(index);
                        else next.add(index);
                        return next;
                      });
                    }}
                  />
                  <span>
                    <span className="table-strong">{candidate.name}</span>
                    <span className="table-sub">
                      <code className="table-mono">{candidate.file}</code> ·{" "}
                      {formatBytes(candidate.size)}
                    </span>
                  </span>
                  {candidate.alreadyAdded ? (
                    <span className="distro-mirror-tag">{t("settings.distros.alreadyAdded")}</span>
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!candidates.some((candidate) => candidate.checked)}
              onClick={handleImport}
            >
              {t("settings.distros.importSelected")}
            </button>
            {importedCount !== null ? (
              <span className="form-message is-good" role="status">
                {t("settings.distros.imported", { count: importedCount })}
              </span>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

function FetchRoutesForm({
  routes,
  onChange,
}: {
  routes: FetchRouteEntry[];
  onChange(routes: FetchRouteEntry[]): void;
}) {
  const { t } = useI18n();
  const [host, setHost] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  function addRoute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hostname = host.trim().toLowerCase();
    const ids = new Set(routes.map((route) => route.id));
    let id = hostname;
    for (let suffix = 2; ids.has(id); suffix += 1) id = `${hostname}-${suffix}`;
    const next = [...routes, { id, host: hostname, targetUrl: targetUrl.trim() }];
    const result = validateFetchRoutes(next);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onChange(next);
    setHost("");
    setTargetUrl("");
    setError(null);
  }

  return (
    <section className="dialog-section" aria-labelledby="settings-fetch-routes-title">
      <h4 className="dialog-section-title" id="settings-fetch-routes-title">
        {t("settings.fetchRoutes.title")}
      </h4>
      {routes.length > 0 ? (
        <div className="data-table-wrap">
          <table className="data-table" aria-labelledby="settings-fetch-routes-title">
            <thead>
              <tr>
                <th scope="col">{t("settings.fetchRoutes.host")}</th>
                <th scope="col">{t("settings.fetchRoutes.target")}</th>
                <th scope="col" className="table-actions-head">
                  {t("common.actions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {routes.map((route) => (
                <tr key={route.id}>
                  <td>
                    <code className="table-mono">{route.host}</code>
                  </td>
                  <td>
                    <code className="table-mono">{route.targetUrl}</code>
                  </td>
                  <td>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        aria-label={t("settings.fetchRoutes.deleteAria", { host: route.host })}
                        onClick={() => {
                          onChange(routes.filter((entry) => entry.id !== route.id));
                          setError(null);
                        }}
                      >
                        {t("settings.fetchRoutes.delete")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <form className="fetch-route-form" onSubmit={addRoute}>
        <label className="form-field">
          <span className="form-field-label">{t("settings.fetchRoutes.host")}</span>
          <input
            className="input input-mono"
            value={host}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setHost(event.target.value);
              setError(null);
            }}
          />
        </label>
        <label className="form-field">
          <span className="form-field-label">{t("settings.fetchRoutes.target")}</span>
          <input
            className="input input-mono"
            value={targetUrl}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setTargetUrl(event.target.value);
              setError(null);
            }}
          />
        </label>
        <button type="submit" className="btn btn-sm">
          {t("settings.fetchRoutes.add")}
        </button>
      </form>
      {error ? (
        <p className="validation is-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="dialog-hint">{t("settings.fetchRoutes.hint")}</p>
    </section>
  );
}

export default function SettingsDialog({
  preferences,
  onChange,
  initialPreflight,
  status,
  activeTab,
  onSelectTab,
  onClose,
}: SettingsDialogProps) {
  const { t } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNoticeId, setEditNoticeId] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeState>>({});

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

  const [wispDraft, setWispDraft] = useState(preferences.wispUrl);
  const [wispTesting, setWispTesting] = useState(false);
  const [wispProbe, setWispProbe] = useState<{
    input: string;
    result: WispProbeResult;
  } | null>(null);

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
    if (initialPreflight) {
      setPreflight(initialPreflight);
      return;
    }
    if (preflightRequested.current) return;
    preflightRequested.current = true;
    void runDiagnostics();
  }, [initialPreflight, runDiagnostics]);

  const handleAddDistro = (fields: DistroFields) => {
    onChange({ customDistros: appendCustomDistros(preferences.customDistros, [fields]) });
    setFormNotice(t("settings.distros.added", { name: fields.name }));
  };

  const clearProbe = (id: string) => {
    setProbes((current) => {
      if (!Object.hasOwn(current, id)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const handleEditDistro = (distro: CustomDistro, fields: DistroFields) => {
    onChange({
      customDistros: preferences.customDistros.map((entry) =>
        entry.id === distro.id ? { id: distro.id, ...fields } : entry,
      ),
    });
    if (distro.url !== fields.url) clearProbe(distro.id);
    setEditingId(null);
    setEditNoticeId(distro.id);
  };

  const handleRemoveDistro = (distro: CustomDistro) => {
    const patch: Partial<Preferences> = {
      customDistros: preferences.customDistros.filter((entry) => entry.id !== distro.id),
    };
    if (preferences.selectedDistroId === distro.id) patch.selectedDistroId = DEFAULT_DISTRO_ID;
    onChange(patch);
    if (editingId === distro.id) setEditingId(null);
    if (editNoticeId === distro.id) setEditNoticeId(null);
    clearProbe(distro.id);
    setFormNotice(t("settings.distros.removed", { name: distro.name }));
  };

  const handleProbe = async (distro: CustomDistro) => {
    const pending: ProbeState = { phase: "testing", message: t("settings.distros.probeSending") };
    setProbes((current) => ({ ...current, [distro.id]: pending }));
    let summary: ProbeState;
    try {
      summary = probeSummary(await probeRemoteDistro(distro.url), t);
    } catch (error) {
      summary = {
        phase: "fail",
        message: t("settings.distros.probeFailed", { detail: errorMessage(error) }),
      };
    }
    setProbes((current) =>
      current[distro.id] === pending ? { ...current, [distro.id]: summary } : current,
    );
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
    setWispProbe(null);
    onChange({ wispUrl: value });
  };

  const testWisp = async () => {
    setWispTesting(true);
    setWispProbe(null);
    try {
      const result = await probeWispServer(wispDraft);
      setWispProbe({ input: wispDraft, result });
    } finally {
      setWispTesting(false);
    }
  };

  const wisp = validateWispUrl(wispDraft);
  const wispResult = wispProbe?.input === wispDraft ? wispProbe.result : null;
  const checks = preflight ? buildChecks(preflight, t) : [];
  const runtimeAffected =
    status === "running" ||
    status === "booting" ||
    status === "stopping" ||
    status === "preflight";

  const categories: { id: SettingsTab; label: string; icon: typeof SlidersIcon }[] = [
    { id: "general", label: t("settings.tab.general"), icon: SlidersIcon },
    { id: "distros", label: t("settings.tab.distros"), icon: HardDriveIcon },
    { id: "network", label: t("settings.tab.network"), icon: GlobeIcon },
    { id: "diagnostics", label: t("settings.tab.diagnostics"), icon: CpuIcon },
    { id: "about", label: t("settings.tab.about"), icon: InfoIcon },
  ];

  return (
    <ModalFrame
      id="dialog-settings-title"
      title={t("settings.title")}
      subtitle={t("settings.subtitle")}
      size="lg"
      className="modal-settings"
      onClose={onClose}
      footer={
        <>
          <span className="modal-foot-note">{t("settings.footNote")}</span>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            {t("common.close")}
          </button>
        </>
      }
    >
      <div className="settings-layout">
        <nav className="settings-nav" role="tablist" aria-label={t("settings.tabsAria")}>
          {categories.map((cat) => {
            const Icon = cat.icon;
            const selected = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                id={`settings-tab-${cat.id}`}
                aria-selected={selected}
                aria-controls={`settings-pane-${cat.id}`}
                className={`settings-nav-item${selected ? " is-active" : ""}`}
                onClick={() => onSelectTab(cat.id)}
              >
                <Icon size={15} />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </nav>

        <div
          className="settings-pane"
          role="tabpanel"
          id={`settings-pane-${activeTab}`}
          aria-labelledby={`settings-tab-${activeTab}`}
        >
          {activeTab === "general" ? (
            <>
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
                        suggested ? String(suggested.mib) : t("settings.runtime.memoryPlaceholder")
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
                    className="select"
                    value={preferences.terminalRenderer}
                    aria-describedby="settings-renderer-hint"
                    onChange={(event) =>
                      onChange({
                        terminalRenderer: event.target.value === "webgl" ? "webgl" : "dom",
                      })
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
            </>
          ) : null}

          {activeTab === "distros" ? (
            <>
              <section className="dialog-section" aria-labelledby="settings-builtin-distros-title">
                <h3 className="dialog-section-title" id="settings-builtin-distros-title">
                  {t("settings.distros.builtinTitle")}
                </h3>
                <ul className="builtin-distro-list">
                  {BUILTIN_DISTROS.map((entry) => (
                    <li key={entry.id} className="builtin-distro-item">
                      <div>
                        <span className="table-strong">{entry.name}</span>
                        <span className="table-sub">
                          {entry.id === "alpine"
                            ? t("settings.distros.builtinAlpineMeta")
                            : t("settings.distros.builtinNoneMeta")}
                        </span>
                      </div>
                      <span className="tag tag-accent">{t("settings.distros.builtinTag")}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="dialog-section" aria-labelledby="settings-distros-title">
                <h3 className="dialog-section-title" id="settings-distros-title">
                  {t("settings.distros.customTitle")}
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
                                      aria-expanded={editingId === distro.id}
                                      aria-label={t("settings.distros.editAria", {
                                        name: distro.name,
                                      })}
                                      onClick={() => {
                                        setEditNoticeId(null);
                                        setEditingId(distro.id);
                                      }}
                                    >
                                      {t("settings.distros.edit")}
                                    </button>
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
                              {editNoticeId === distro.id ? (
                                <tr className="data-table-detail">
                                  <td colSpan={3}>
                                    <span className="form-message is-good" role="status">
                                      {t("settings.distros.updated", { name: distro.name })}
                                    </span>
                                  </td>
                                </tr>
                              ) : null}
                              {editingId === distro.id ? (
                                <tr className="data-table-detail">
                                  <td colSpan={3}>
                                    <DistroForm
                                      distro={distro}
                                      onSave={(fields) => handleEditDistro(distro, fields)}
                                      onCancel={() => setEditingId(null)}
                                    />
                                  </td>
                                </tr>
                              ) : null}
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

                <DistroForm
                  onSave={handleAddDistro}
                  notice={formNotice}
                  onClearNotice={() => setFormNotice(null)}
                />

                <DistroMirrorImport
                  distros={preferences.customDistros}
                  onImport={(entries) =>
                    onChange({
                      customDistros: appendCustomDistros(preferences.customDistros, entries),
                    })
                  }
                />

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
            </>
          ) : null}

          {activeTab === "network" ? (
            <section className="dialog-section" aria-labelledby="settings-wisp-title">
              <h3 className="dialog-section-title" id="settings-wisp-title">
                {t("settings.wisp.title")}
              </h3>
              <div className="wisp-probe-form">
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
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!wisp.ok || !wisp.url || wispTesting}
                  onClick={() => void testWisp()}
                >
                  {t(wispTesting ? "settings.wisp.testing" : "settings.wisp.test")}
                </button>
              </div>
              {wisp.ok ? (
                wisp.url ? (
                  <p className="validation is-ok">{t("settings.wisp.valid", { url: wisp.url })}</p>
                ) : (
                  <p className="validation is-ok">{t("settings.wisp.blank")}</p>
                )
              ) : (
                <p className="validation is-error" role="alert">
                  {wisp.error}
                </p>
              )}
              {wispResult ? (
                <p className={`validation ${wispResult.ok ? "is-ok" : "is-error"}`} role="status">
                  {wispResult.ok
                    ? t("settings.wisp.probeOk", {
                        ms: wispResult.latencyMs,
                        credit: wispResult.initialCredit,
                      })
                    : wispResult.error}
                </p>
              ) : null}

              <div className="dialog-notice is-warn">
                <p>
                  <strong>{t("settings.wisp.privacyTitle")}</strong> {t("settings.wisp.privacy")}
                </p>
                <p>
                  <strong>{t("settings.wisp.whitelistTitle")}</strong>{" "}
                  {t("settings.wisp.whitelist")}
                </p>
              </div>
              <FetchRoutesForm
                routes={preferences.fetchRoutes}
                onChange={(fetchRoutes) => onChange({ fetchRoutes })}
              />
            </section>
          ) : null}

          {activeTab === "diagnostics" ? (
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
                          {check.state === "pass" ? (
                            <CheckIcon size={13} />
                          ) : check.state === "warn" ? (
                            "!"
                          ) : (
                            <CloseIcon size={13} />
                          )}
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
          ) : null}

          {activeTab === "about" ? (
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
              <p style={{ marginTop: 12, marginBottom: 0 }}>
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
          ) : null}
        </div>
      </div>
    </ModalFrame>
  );
}
