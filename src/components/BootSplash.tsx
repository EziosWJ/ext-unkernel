// The workspace before/around a run (spec 3.1): the welcome card for idle and
// stopped, the JSPI/WebAssembly diagnostics for unsupported browsers, the
// staged boot progress with the host log, and the error card with Retry.
import { useEffect, useRef } from "react";
import { distroDescription } from "../i18n/distroText";
import { useI18n } from "../i18n/I18nContext";
import type { TFunction } from "../i18n/translate";
import type { DistroEntry } from "../runtime/distros";
import type { BootProgressState, KernelSnapshotState } from "../runtime/kernelController";
import type { Preferences } from "../runtime/preferences";

export interface BootSplashProps {
  snapshot: KernelSnapshotState;
  preferences: Preferences;
  /** The distro resolved for the next boot. */
  distro: DistroEntry;
  onBoot(): void;
  onCancelBoot(): void;
  onForceStop(): void;
  onOpenSettings(): void;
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

function wispHost(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (/^wss?:\/\//i.test(value)) {
    try {
      return new URL(value).host || value;
    } catch {
      return value;
    }
  }
  return value;
}

function imageLabel(distro: DistroEntry, t: TFunction): string {
  if (distro.url === null) return t("boot.image.initramfsOnly");
  if (distro.url.startsWith("./")) return t("boot.image.bundled", { url: distro.url });
  return distro.url;
}

function memoryLabel(preferences: Preferences, t: TFunction): string {
  return preferences.memoryMiB === null
    ? t("boot.memory.auto")
    : t("boot.memory.mib", { mib: preferences.memoryMiB });
}

function persistenceLabel(preferences: Preferences, t: TFunction): string {
  return preferences.persistData ? t("boot.data.persistent") : t("boot.data.temporary");
}

function networkLabel(preferences: Preferences, t: TFunction): string {
  const host = wispHost(preferences.wispUrl);
  return host
    ? t("boot.network.wisp", { host })
    : t("boot.network.offline");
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
  distro,
  onBoot,
  onCancelBoot,
  onForceStop,
  onOpenSettings,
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
          <div className="boot-eyebrow">{t("boot.unsupported.eyebrow")}</div>
          <h1 className="boot-title" id="unsupported-title">
            {t("boot.unsupported.title")}
          </h1>
          <p className="boot-subtitle">{t("boot.unsupported.subtitle")}</p>

          {checks.length > 0 ? (
            <ul className="diagnostics">
              {checks.map((check) => (
                <li
                  key={check.label}
                  className={`diagnostic ${check.ok ? "is-pass" : "is-fail"}`}
                >
                  <span className="diagnostic-mark" aria-hidden="true">
                    {check.ok ? "✓" : "✕"}
                  </span>
                  <span className="diagnostic-body">
                    <span className="diagnostic-title">
                      {check.label}:{" "}
                      {check.ok ? t("common.available") : t("common.missing")}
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

          <h2 className="boot-log-label">{t("boot.guide.title")}</h2>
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

          <div className="boot-actions" style={{ marginTop: 18 }}>
            <button type="button" className="btn btn-primary" onClick={onBoot}>
              {t("boot.checkAgain")}
            </button>
            <button type="button" className="btn" onClick={onOpenSettings}>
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
            <div>
              <div className="boot-eyebrow">
                {snapshot.status === "preflight"
                  ? t("boot.progress.eyebrowPreflight")
                  : t("boot.progress.eyebrowBooting")}
              </div>
              <h1 className="boot-title" id="boot-progress-title" style={{ margin: "4px 0 0" }}>
                {snapshot.status === "preflight"
                  ? t("boot.progress.titlePreflight")
                  : t("boot.progress.titleStarting", { distro: distro.name })}
              </h1>
            </div>
          </div>
          <p className="boot-subtitle" style={{ marginTop: 10 }}>
            {progress?.message ?? snapshot.detail}
          </p>

          <ul className="stage-track" aria-label={t("boot.progress.stagesAria")}>
            {BOOT_STEPS.map((label, index) => {
              const state = index < current ? "is-done" : index === current ? "is-active" : "";
              return (
                <li key={label} className={`stage-chip ${state}`.trim()} aria-current={index === current ? "step" : undefined}>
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

          <span className="boot-log-label">{t("boot.progress.hostLog")}</span>
          <pre className="boot-log" ref={logRef} aria-live="polite">
            {snapshot.log.join("\n")}
          </pre>

          <div className="boot-actions" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-danger" onClick={onCancelBoot}>
              {t("boot.progress.cancel")}
            </button>
            <span className="boot-note" style={{ margin: 0 }}>
              {t("boot.progress.cancelNote")}
            </span>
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
            <div>
              <div className="boot-eyebrow">{t("boot.stopping.eyebrow")}</div>
              <h1 className="boot-title" id="stopping-title" style={{ margin: "4px 0 0" }}>
                {t("boot.stopping.title")}
              </h1>
            </div>
          </div>
          <p className="boot-subtitle" style={{ marginTop: 10 }}>
            {t("boot.stopping.detail", { detail: snapshot.detail })}
          </p>
          <div className="boot-actions">
            <button type="button" className="btn btn-danger" onClick={onForceStop}>
              {t("boot.forceStop")}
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
          <div className="boot-eyebrow">{t("boot.error.eyebrow")}</div>
          <h1 className="boot-title" id="boot-error-title">
            {t("boot.error.title")}
          </h1>
          <p className="error-detail">{snapshot.detail}</p>

          {snapshot.problems.length > 0 ? (
            <>
              <h2 className="boot-log-label">{t("boot.error.problems")}</h2>
              <ul className="problems">
                {snapshot.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </>
          ) : null}

          <div className="boot-actions" style={{ marginTop: 18 }}>
            <button type="button" className="btn btn-primary" onClick={onBoot}>
              {t("boot.error.retry")}
            </button>
            <button type="button" className="btn" onClick={onOpenSettings}>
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

  // idle / stopped / anything else reached before a run: the welcome card.
  const exitLine = describeExit(snapshot, t);

  return (
    <div className="boot-splash">
      <section className="boot-card" aria-labelledby="welcome-title">
        <div className="boot-eyebrow">{t("boot.welcome.eyebrow")}</div>
        <h1 className="boot-title" id="welcome-title">
          {t("boot.welcome.title")}
        </h1>
        <p className="boot-subtitle">{t("boot.welcome.subtitle")}</p>

        {exitLine ? <p className="boot-exit">{exitLine}</p> : null}
        {snapshot.status === "stopped" && !exitLine ? (
          <p className="boot-exit">{snapshot.detail}</p>
        ) : null}

        <div className="boot-distro">
          <span className="boot-distro-name">{distro.name}</span>
          <span className={`tag ${distro.builtin ? "tag-accent" : ""}`.trim()}>
            {distro.builtin ? t("boot.tag.builtin") : t("boot.tag.remote")}
          </span>
          {distro.url ? (
            <span className="tag" title={t("boot.tag.rangeTitle")}>
              {t("boot.tag.range")}
            </span>
          ) : (
            <span className="tag">{t("boot.tag.noExtra")}</span>
          )}
          <span className="boot-distro-desc">
            {distroDescription(distro, t) ?? imageLabel(distro, t)}
          </span>
        </div>

        <div className="boot-meta">
          <div className="boot-meta-item">
            <span className="boot-meta-label">{t("boot.meta.image")}</span>
            <span className="boot-meta-value is-mono">{imageLabel(distro, t)}</span>
          </div>
          <div className="boot-meta-item">
            <span className="boot-meta-label">{t("boot.meta.memory")}</span>
            <span className="boot-meta-value">{memoryLabel(preferences, t)}</span>
          </div>
          <div className="boot-meta-item">
            <span className="boot-meta-label">{t("boot.meta.dataDisk")}</span>
            <span className="boot-meta-value">{persistenceLabel(preferences, t)}</span>
          </div>
          <div className="boot-meta-item">
            <span className="boot-meta-label">{t("boot.meta.network")}</span>
            <span className="boot-meta-value">{networkLabel(preferences, t)}</span>
          </div>
        </div>

        <div className="boot-actions">
          <button type="button" className="btn btn-primary" onClick={onBoot}>
            {t("boot.welcome.boot")}
          </button>
          <button type="button" className="btn" onClick={onOpenSettings}>
            {t("boot.welcome.settings")}
          </button>
        </div>
        <p className="boot-note">{t("boot.welcome.note")}</p>
      </section>
    </div>
  );
}
