// Interactive Launchpad (idle/stopped), staged boot progress (preflight/booting),
// shutdown state (stopping), and diagnostics/error cards (unsupported/error).
import { useEffect, useRef } from "react";
import { distroDescription } from "../i18n/distroText";
import { useI18n } from "../i18n/I18nContext";
import type { TFunction } from "../i18n/translate";
import type { DistroEntry } from "../runtime/distros";
import type { BootProgressState, KernelSnapshotState } from "../runtime/kernelController";
import type { Preferences } from "../runtime/preferences";
import type { PreflightDiagnostics } from "../runtime/preflight";
import {
  AlertTriangleIcon,
  CheckIcon,
  CloseIcon,
  GlobeIcon,
  HardDriveIcon,
  PlayIcon,
  PlusIcon,
  SettingsIcon,
  SlidersIcon,
  ZapIcon,
} from "./Icons";
import type { SettingsTab } from "./SettingsDialog";

export interface BootSplashProps {
  snapshot: KernelSnapshotState;
  preferences: Preferences;
  distros: readonly DistroEntry[];
  /** The distro resolved for the next boot. */
  distro: DistroEntry;
  networkLabel: string;
  mountPreflight: PreflightDiagnostics | null;
  onSelectDistro(id: string): void;
  onBoot(): void;
  onCancelBoot(): void;
  onForceStop(): void;
  onOpenSettings(tab: SettingsTab): void;
  onOpenStorage(): void;
}

const BOOT_STEPS = [
  "boot.step.worker",
  "boot.step.download",
  "boot.step.compile",
  "boot.step.memory",
  "boot.step.boot",
] as const;

function stageIndex(stage: BootProgressState["stage"] | null): number {
  switch (stage) {
    case "worker":
      return 0;
    case "download":
      return 1;
    case "compile":
    case "compiled":
      return 2;
    case "memory":
    case "instantiate":
      return 3;
    case "start":
      return 4;
    default:
      return 0;
  }
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function distroCardMeta(entry: DistroEntry, t: TFunction): string {
  if (entry.id === "alpine") return t("boot.launchpad.alpineMeta");
  if (entry.id === "none") return t("boot.launchpad.busyboxMeta");
  return t("boot.launchpad.remoteMeta");
}

function describeExit(snapshot: KernelSnapshotState, t: TFunction): string | null {
  const exit = snapshot.exit;
  if (!exit) return null;
  const reason = exit.reason && exit.reason !== exit.kind ? ` · ${exit.reason}` : "";
  return t("boot.exit.lastRun", { kind: exit.kind, code: exit.code, reason });
}

export default function BootSplash({
  snapshot,
  preferences,
  distros,
  distro,
  networkLabel,
  mountPreflight,
  onSelectDistro,
  onBoot,
  onCancelBoot,
  onForceStop,
  onOpenSettings,
  onOpenStorage,
}: BootSplashProps) {
  const { t } = useI18n();
  const logRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [snapshot.log, snapshot.status]);

  if (snapshot.status === "unsupported") {
    const support = snapshot.preflight?.support;
    const checks = support
      ? [
          { label: "WebAssembly", ok: support.wasm, detail: t("boot.check.wasm.detail") },
          {
            label: "BigInt",
            ok: support.bigint,
            detail: t("boot.check.bigint.detail"),
          },
          {
            label: "JSPI",
            ok: support.jspi,
            detail: t("boot.check.jspi.detail"),
          },
        ]
      : [];

    return (
      <div className="boot-splash">
        <section className="boot-card" aria-labelledby="unsupported-title">
          <div className="boot-card-head">
            <h1 className="boot-title" id="unsupported-title">
              {t("boot.unsupported.title")}
            </h1>
            <span className="readiness-pill is-fail">
              <CloseIcon size={13} />
              <span>{t("boot.launchpad.jspiMissing")}</span>
            </span>
          </div>
          <p className="boot-subtitle">{t("boot.unsupported.subtitle")}</p>

          {checks.length > 0 ? (
            <ul className="diagnostics">
              {checks.map((check) => (
                <li
                  key={check.label}
                  className={`diagnostic ${check.ok ? "is-pass" : "is-fail"}`}
                >
                  <span className="diagnostic-mark" aria-hidden="true">
                    {check.ok ? <CheckIcon size={13} /> : <CloseIcon size={13} />}
                  </span>
                  <span className="diagnostic-body">
                    <span className="diagnostic-title">
                      {check.label}: {check.ok ? t("common.available") : t("common.missing")}
                    </span>
                    <span className="diagnostic-detail"> {check.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {snapshot.problems.length > 0 ? (
            <ul className="problems">
              {snapshot.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}

          <h2 className="boot-section-label">{t("boot.guide.title")}</h2>
          <ul className="browser-guide">
            <li>
              <span className="guide-name">Chrome / Edge</span>
              <span className="guide-version">{t("boot.guide.chrome")}</span>
            </li>
            <li>
              <span className="guide-name">Firefox</span>
              <span className="guide-version">{t("boot.guide.firefox")}</span>
            </li>
            <li>
              <span className="guide-name">Safari</span>
              <span className="guide-version">{t("boot.guide.safari")}</span>
            </li>
          </ul>

          <div className="boot-actions">
            <button type="button" className="btn btn-primary" onClick={onBoot}>
              {t("boot.checkAgain")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onOpenSettings("diagnostics")}
            >
              {t("boot.openSettings")}
            </button>
          </div>
          <p className="boot-note">{t("boot.unsupported.note")}</p>
        </section>
      </div>
    );
  }

  if (snapshot.status === "preflight" || snapshot.status === "booting") {
    const progress = snapshot.progress;
    const current = stageIndex(progress?.stage ?? null);
    const fraction = progress?.fraction ?? null;
    const loaded = progress?.loaded ?? null;
    const total = progress?.total ?? null;
    const indeterminate = fraction === null;

    return (
      <div className="boot-splash">
        <section className="boot-card" aria-labelledby="boot-progress-title">
          <div className="boot-status-head">
            <span className="spinner" aria-hidden="true" />
            <div className="boot-status-copy">
              <h1 className="boot-title" id="boot-progress-title">
                {snapshot.status === "preflight"
                  ? t("boot.progress.titlePreflight")
                  : t("boot.progress.titleStarting", { distro: distro.name })}
              </h1>
              <p className="boot-subtitle">{progress?.message ?? snapshot.detail}</p>
            </div>
          </div>

          <ul className="stage-track" aria-label={t("boot.progress.stagesAria")}>
            {BOOT_STEPS.map((label, index) => {
              const state = index < current ? "is-done" : index === current ? "is-active" : "";
              return (
                <li
                  key={label}
                  className={`stage-chip ${state}`.trim()}
                  aria-current={index === current ? "step" : undefined}
                >
                  {t(label)}
                </li>
              );
            })}
          </ul>

          <div
            className={`progress-track${indeterminate ? " is-indeterminate" : ""}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
            aria-label={t("boot.progress.aria")}
          >
            <div
              className="progress-fill"
              style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
            />
          </div>
          <div className="progress-meta">
            <span className="bytes">
              {loaded !== null
                ? `${formatBytes(loaded)}${total !== null ? ` / ${formatBytes(total)}` : ""}`
                : t("boot.progress.waitingForOutput")}
            </span>
            <span>
              {fraction === null
                ? t("boot.progress.working")
                : `${Math.round(fraction * 100)}%`}
            </span>
          </div>

          <span className="boot-section-label">{t("boot.progress.hostLog")}</span>
          <pre className="boot-log" ref={logRef} aria-live="polite">
            {snapshot.log.join("\n")}
          </pre>

          <div className="boot-actions">
            <button type="button" className="btn btn-danger" onClick={onCancelBoot}>
              {t("boot.progress.cancel")}
            </button>
            <span className="boot-note-inline">{t("boot.progress.cancelNote")}</span>
          </div>
        </section>
      </div>
    );
  }

  if (snapshot.status === "stopping") {
    return (
      <div className="boot-splash">
        <section className="boot-card" aria-labelledby="stopping-title">
          <div className="boot-status-head">
            <span className="spinner" aria-hidden="true" />
            <div className="boot-status-copy">
              <h1 className="boot-title" id="stopping-title">
                {t("boot.stopping.title")}
              </h1>
              <p className="boot-subtitle">
                {t("boot.stopping.detail", { detail: snapshot.detail })}
              </p>
            </div>
          </div>
          <div className="boot-actions">
            <button type="button" className="btn btn-danger" onClick={onForceStop}>
              <ZapIcon size={14} />
              <span>{t("boot.forceStop")}</span>
            </button>
          </div>
          <p className="boot-note">{t("boot.stopping.note")}</p>
        </section>
      </div>
    );
  }

  if (snapshot.status === "error") {
    return (
      <div className="boot-splash">
        <section className="boot-card" aria-labelledby="boot-error-title">
          <div className="boot-card-head">
            <h1 className="boot-title" id="boot-error-title">
              {t("boot.error.title")}
            </h1>
            <span className="readiness-pill is-fail">
              <AlertTriangleIcon size={13} />
              <span>{t("status.error")}</span>
            </span>
          </div>
          <p className="error-detail">{snapshot.detail}</p>

          {snapshot.problems.length > 0 ? (
            <>
              <h2 className="boot-section-label">{t("boot.error.problems")}</h2>
              <ul className="problems">
                {snapshot.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </>
          ) : null}

          <div className="boot-actions">
            <button type="button" className="btn btn-primary" onClick={onBoot}>
              {t("boot.error.retry")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onOpenSettings("diagnostics")}
            >
              {t("boot.openSettings")}
            </button>
          </div>
          <p className="boot-note">{t("boot.error.note")}</p>

          {snapshot.log.length > 0 ? (
            <details className="details-toggle">
              <summary>
                {snapshot.log.length === 1
                  ? t("boot.error.hostLogLinesOne")
                  : t("boot.error.hostLogLinesMany", { count: snapshot.log.length })}
              </summary>
              <pre className="boot-log" ref={logRef}>
                {snapshot.log.join("\n")}
              </pre>
            </details>
          ) : null}
        </section>
      </div>
    );
  }

  // idle / stopped Launchpad
  const exitLine = describeExit(snapshot, t);
  const jspiState =
    mountPreflight === null
      ? "checking"
      : mountPreflight.support.ok
        ? "ready"
        : "missing";
  const memoryValue =
    preferences.memoryMiB === null
      ? t("common.auto")
      : t("boot.memory.mib", { mib: preferences.memoryMiB });
  const diskValue = preferences.persistData
    ? t("boot.launchpad.persistent")
    : t("boot.launchpad.temporary");

  return (
    <div className="boot-splash">
      <section className="launchpad" aria-labelledby="launchpad-title">
        <header className="launchpad-head">
          <div className="launchpad-title-group">
            <h1 className="launchpad-title" id="launchpad-title">
              {t("boot.launchpad.title")}
            </h1>
            <p className="launchpad-subtitle">{t("boot.launchpad.subtitle")}</p>
          </div>

          <button
            type="button"
            className={`readiness-pill is-${jspiState}`}
            onClick={() => onOpenSettings("diagnostics")}
            title={t("boot.launchpad.openDiagnostics")}
          >
            {jspiState === "ready" ? (
              <CheckIcon size={13} />
            ) : jspiState === "missing" ? (
              <CloseIcon size={13} />
            ) : (
              <span className="spinner spinner-sm" aria-hidden="true" />
            )}
            <span>
              {jspiState === "ready"
                ? t("boot.launchpad.jspiReady")
                : jspiState === "missing"
                  ? t("boot.launchpad.jspiMissing")
                  : t("boot.launchpad.jspiChecking")}
            </span>
          </button>
        </header>

        {jspiState === "missing" ? (
          <div className="launchpad-alert" role="alert">
            <AlertTriangleIcon size={15} />
            <span>{t("boot.launchpad.jspiWarning")}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onOpenSettings("diagnostics")}
            >
              {t("boot.launchpad.openDiagnostics")}
            </button>
          </div>
        ) : null}

        {exitLine ? <p className="boot-exit">{exitLine}</p> : null}
        {snapshot.status === "stopped" && !exitLine ? (
          <p className="boot-exit">{snapshot.detail}</p>
        ) : null}

        <div className="distro-grid" role="group" aria-label={t("topbar.distroAria")}>
          {distros.map((entry) => {
            const selected = entry.id === distro.id;
            const desc = distroDescription(entry, t);
            return (
              <button
                key={entry.id}
                type="button"
                className={`distro-card${selected ? " is-selected" : ""}`}
                aria-pressed={selected}
                onClick={() => onSelectDistro(entry.id)}
              >
                <div className="distro-card-top">
                  <span className="distro-card-name">{entry.name}</span>
                  <span className="distro-card-check" aria-hidden="true">
                    {selected ? <CheckIcon size={13} /> : null}
                  </span>
                </div>
                <span className="distro-card-meta">{distroCardMeta(entry, t)}</span>
                {desc ? <span className="distro-card-desc">{desc}</span> : null}
              </button>
            );
          })}

          <button
            type="button"
            className="distro-card distro-card-add"
            onClick={() => onOpenSettings("distros")}
          >
            <div className="distro-card-top">
              <span className="distro-card-name">
                <PlusIcon size={14} />
                <span>{t("boot.launchpad.addRemote")}</span>
              </span>
            </div>
            <span className="distro-card-meta">{t("boot.launchpad.addRemoteDesc")}</span>
          </button>
        </div>

        <div className="config-pills">
          <button
            type="button"
            className="config-pill"
            onClick={() => onOpenSettings("general")}
          >
            <SlidersIcon size={13} />
            <span className="config-pill-key">{t("boot.launchpad.configMemory")}:</span>
            <span className="config-pill-val">{memoryValue}</span>
          </button>

          <button type="button" className="config-pill" onClick={onOpenStorage}>
            <HardDriveIcon size={13} />
            <span className="config-pill-key">{t("boot.launchpad.configDisk")}:</span>
            <span className="config-pill-val">{diskValue}</span>
          </button>

          <button
            type="button"
            className="config-pill"
            onClick={() => onOpenSettings("network")}
          >
            <GlobeIcon size={13} />
            <span className="config-pill-key">{t("boot.launchpad.configNetwork")}:</span>
            <span className="config-pill-val">{networkLabel}</span>
          </button>
        </div>

        <div className="launchpad-actions">
          <button type="button" className="btn btn-primary btn-cta" onClick={onBoot}>
            <PlayIcon size={14} />
            <span>{t("boot.launchpad.bootDistro", { distro: distro.name })}</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => onOpenSettings("general")}
          >
            <SettingsIcon size={14} />
            <span>{t("boot.launchpad.allSettings")}</span>
          </button>
        </div>

        <p className="boot-note">{t("boot.welcome.note")}</p>
      </section>
    </div>
  );
}
