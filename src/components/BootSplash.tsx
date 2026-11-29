// The workspace before/around a run (spec 3.1): the welcome card for idle and
// stopped, the JSPI/WebAssembly diagnostics for unsupported browsers, the
// staged boot progress with the host log, and the error card with Retry.
import { useEffect, useRef } from "react";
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

const BOOT_STEPS = ["Worker", "Download", "Compile", "Memory", "Boot"] as const;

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

function imageLabel(distro: DistroEntry): string {
  if (distro.url === null) return "Initramfs only (no distro image)";
  if (distro.url.startsWith("./")) return `Bundled · ${distro.url}`;
  return distro.url;
}

function memoryLabel(preferences: Preferences): string {
  return preferences.memoryMiB === null
    ? "Auto (sized to the browser)"
    : `${preferences.memoryMiB} MiB`;
}

function persistenceLabel(preferences: Preferences): string {
  return preferences.persistData
    ? "Persistent /data · IndexedDB, one tab at a time"
    : "Temporary session · no /data disk";
}

function networkLabel(preferences: Preferences): string {
  const host = wispHost(preferences.wispUrl);
  return host ? `Wisp proxy · ${host}` : "Offline · no eth0 in the guest";
}

function describeExit(snapshot: KernelSnapshotState): string | null {
  const exit = snapshot.exit;
  if (!exit) return null;
  const reason = exit.reason && exit.reason !== exit.kind ? ` · ${exit.reason}` : "";
  return `Last run ended: ${exit.kind} (code ${exit.code})${reason}`;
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
  const logRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [snapshot.log, snapshot.status]);

  if (snapshot.status === "unsupported") {
    const support = snapshot.preflight?.support;
    const checks = support
      ? [
          { label: "WebAssembly", ok: support.wasm, detail: "Core WebAssembly support." },
          {
            label: "BigInt",
            ok: support.bigint,
            detail: "64-bit integer literals used by the kernel.",
          },
          {
            label: "JSPI",
            ok: support.jspi,
            detail: "WebAssembly.Suspending / WebAssembly.promising stack switching.",
          },
        ]
      : [];

    return (
      <div className="boot-splash">
        <section className="boot-card" aria-labelledby="unsupported-title">
          <div className="boot-eyebrow">Preflight failed</div>
          <h1 className="boot-title" id="unsupported-title">
            This browser cannot boot the kernel
          </h1>
          <p className="boot-subtitle">
            Nothing was downloaded: the support check stopped before the kernel bundle or the
            distro image was requested. Unkernel needs WebAssembly plus JSPI (JavaScript Promise
            Integration) to run a Linux kernel on the page&apos;s main thread stack.
          </p>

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
                      {check.label}: {check.ok ? "available" : "missing"}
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

          <h2 className="boot-log-label">Use a browser with JSPI</h2>
          <ul className="browser-guide">
            <li>
              <span className="guide-name">Chrome / Edge</span>
              <span className="guide-version">version 137 or newer (desktop and Android)</span>
            </li>
            <li>
              <span className="guide-name">Firefox</span>
              <span className="guide-version">version 153 or newer</span>
            </li>
            <li>
              <span className="guide-name">Safari</span>
              <span className="guide-version">version 27 or newer (macOS and iOS)</span>
            </li>
          </ul>

          <div className="boot-actions" style={{ marginTop: 18 }}>
            <button type="button" className="btn btn-primary" onClick={onBoot}>
              Check again
            </button>
            <button type="button" className="btn" onClick={onOpenSettings}>
              Open settings
            </button>
          </div>
          <p className="boot-note">
            In an embedded GoDesk window, update the browser that hosts GoDesk; the plugin cannot
            add the missing WebAssembly feature.
          </p>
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
                {snapshot.status === "preflight" ? "Checking this browser" : "Booting Linux"}
              </div>
              <h1 className="boot-title" id="boot-progress-title" style={{ margin: "4px 0 0" }}>
                {snapshot.status === "preflight" ? "Environment preflight" : `Starting ${distro.name}`}
              </h1>
            </div>
          </div>
          <p className="boot-subtitle" style={{ marginTop: 10 }}>
            {progress?.message ?? snapshot.detail}
          </p>

          <ul className="stage-track" aria-label="Boot stages">
            {BOOT_STEPS.map((label, index) => {
              const state = index < current ? "is-done" : index === current ? "is-active" : "";
              return (
                <li key={label} className={`stage-chip ${state}`.trim()} aria-current={index === current ? "step" : undefined}>
                  {label}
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
            aria-label="Boot progress"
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
                : "Waiting for host output…"}
            </span>
            <span>{fraction === null ? "Working…" : `${Math.round(fraction * 100)}%`}</span>
          </div>

          <span className="boot-log-label">Host log</span>
          <pre className="boot-log" ref={logRef} aria-live="polite">
            {snapshot.log.join("\n")}
          </pre>

          <div className="boot-actions" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-danger" onClick={onCancelBoot}>
              Cancel boot
            </button>
            <span className="boot-note" style={{ margin: 0 }}>
              Cancelling aborts the download or the boot; the worker is thrown away.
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
              <div className="boot-eyebrow">Shutting down</div>
              <h1 className="boot-title" id="stopping-title" style={{ margin: "4px 0 0" }}>
                Powering off the guest
              </h1>
            </div>
          </div>
          <p className="boot-subtitle" style={{ marginTop: 10 }}>
            {snapshot.detail} Waiting up to 8 seconds for the guest to exit cleanly.
          </p>
          <div className="boot-actions">
            <button type="button" className="btn btn-danger" onClick={onForceStop}>
              Force stop
            </button>
          </div>
          <p className="boot-note">
            Force stop tries one short disk sync, then terminates the worker; unsaved guest
            changes may be lost.
          </p>
        </section>
      </div>
    );
  }

  if (snapshot.status === "error") {
    return (
      <div className="boot-splash">
        <section className="boot-card" aria-labelledby="boot-error-title">
          <div className="boot-eyebrow">Boot failed</div>
          <h1 className="boot-title" id="boot-error-title">
            The Linux VM did not start
          </h1>
          <p className="error-detail">{snapshot.detail}</p>

          {snapshot.problems.length > 0 ? (
            <>
              <h2 className="boot-log-label">Problems</h2>
              <ul className="problems">
                {snapshot.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </>
          ) : null}

          <div className="boot-actions" style={{ marginTop: 18 }}>
            <button type="button" className="btn btn-primary" onClick={onBoot}>
              Retry boot
            </button>
            <button type="button" className="btn" onClick={onOpenSettings}>
              Open settings
            </button>
          </div>
          <p className="boot-note">
            Retrying boots a fresh instance. If it repeats, check the network, the selected
            image URL, or give the kernel more memory in Settings.
          </p>

          {snapshot.log.length > 0 ? (
            <details className="details-toggle">
              <summary>Host log ({snapshot.log.length} lines)</summary>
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
  const exitLine = describeExit(snapshot);

  return (
    <div className="boot-splash">
      <section className="boot-card" aria-labelledby="welcome-title">
        <div className="boot-eyebrow">Browser Linux · WebAssembly</div>
        <h1 className="boot-title" id="welcome-title">
          A real Linux VM, in this tab
        </h1>
        <p className="boot-subtitle">
          A Linux kernel and userland run inside a single-core Web Worker beside this page, with
          no host backend and no container on the GoDesk server. Nothing is downloaded until you
          press Boot.
        </p>

        {exitLine ? <p className="boot-exit">{exitLine}</p> : null}
        {snapshot.status === "stopped" && !exitLine ? (
          <p className="boot-exit">{snapshot.detail}</p>
        ) : null}

        <div className="boot-distro">
          <span className="boot-distro-name">{distro.name}</span>
          <span className={`tag ${distro.builtin ? "tag-accent" : ""}`.trim()}>
            {distro.builtin ? "built-in" : "remote image"}
          </span>
          {distro.url ? (
            <span className="tag" title="Loaded on demand with HTTP Range requests">
              range-loaded
            </span>
          ) : (
            <span className="tag">0 MiB extra</span>
          )}
          <span className="boot-distro-desc">{distro.description ?? imageLabel(distro)}</span>
        </div>

        <div className="boot-meta">
          <div className="boot-meta-item">
            <span className="boot-meta-label">Image</span>
            <span className="boot-meta-value is-mono">{imageLabel(distro)}</span>
          </div>
          <div className="boot-meta-item">
            <span className="boot-meta-label">Memory</span>
            <span className="boot-meta-value">{memoryLabel(preferences)}</span>
          </div>
          <div className="boot-meta-item">
            <span className="boot-meta-label">Data disk</span>
            <span className="boot-meta-value">{persistenceLabel(preferences)}</span>
          </div>
          <div className="boot-meta-item">
            <span className="boot-meta-label">Network</span>
            <span className="boot-meta-value">{networkLabel(preferences)}</span>
          </div>
        </div>

        <div className="boot-actions">
          <button type="button" className="btn btn-primary" onClick={onBoot}>
            Boot Linux
          </button>
          <button type="button" className="btn" onClick={onOpenSettings}>
            Settings
          </button>
        </div>
        <p className="boot-note">
          Single-core Web Worker; window closing terminates the VM. Persisted changes live in
          the browser&apos;s IndexedDB — press Sync or power off cleanly before closing.
        </p>
      </section>
    </div>
  );
}
