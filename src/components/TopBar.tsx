// Minimal 40px single-row top bar: brand mark, status badge, contextual
// distro pill during active runs, and strictly status-driven lifecycle actions.
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/translate";
import type { DistroEntry } from "../runtime/distros";
import type { KernelSnapshotState } from "../runtime/kernelController";
import { PlayIcon, RefreshCwIcon, RotateCcwIcon, TerminalIcon, ZapIcon } from "./Icons";
import PowerMenu from "./PowerMenu";

export interface TopBarProps {
  snapshot: KernelSnapshotState;
  distro: DistroEntry;
  syncing: boolean;
  compact?: boolean;
  onBoot(): void;
  onCancelBoot(): void;
  onRestart(): void;
  onPoweroff(): void;
  onForceStop(): void;
  onSync(): void;
}

const STATUS_KEYS: Record<KernelSnapshotState["status"], MessageKey> = {
  idle: "status.idle",
  preflight: "status.preflight",
  booting: "status.booting",
  running: "status.running",
  stopping: "status.stopping",
  stopped: "status.stopped",
  error: "status.error",
  unsupported: "status.unsupported",
};

export default function TopBar({
  snapshot,
  distro,
  syncing,
  compact = false,
  onBoot,
  onCancelBoot,
  onRestart,
  onPoweroff,
  onForceStop,
  onSync,
}: TopBarProps) {
  const { t } = useI18n();
  const status = snapshot.status;
  const busy = status === "preflight" || status === "booting" || status === "stopping";
  const showDistroPill =
    status === "preflight" ||
    status === "booting" ||
    status === "running" ||
    status === "stopping" ||
    status === "error";
  const activeDistro = snapshot.distro ?? distro;
  const activeIsBuiltin =
    "builtin" in activeDistro
      ? activeDistro.builtin
      : activeDistro.id === "alpine" || activeDistro.id === "none";
  const distroSource = activeDistro.url ?? t("boot.image.initramfsOnly");

  return (
    <header className={`topbar${compact ? " is-compact" : ""}`}>
      <div className="topbar-left">
        <div className="brand" title={t("topbar.brandTitle")}>
          <span className="brand-mark" aria-hidden="true">
            <TerminalIcon size={13} />
          </span>
          {!compact ? <span className="brand-name">Unkernel Linux</span> : null}
        </div>

        <span
          className={`status-badge status-${status}${busy ? " is-busy" : ""}`}
          title={status === "idle" ? t("kernel.initialDetail") : snapshot.detail}
          aria-live="polite"
        >
          <span className="status-dot" aria-hidden="true" />
          <span>{t(STATUS_KEYS[status])}</span>
        </span>

        {showDistroPill ? (
          <span className="distro-pill" title={distroSource}>
            <span className="distro-pill-name">{activeDistro.name}</span>
            {!activeIsBuiltin ? (
              <span className="distro-pill-tag">{t("topbar.distroRemote")}</span>
            ) : null}
          </span>
        ) : null}
      </div>

      <div className="topbar-right" role="group" aria-label={t("topbar.lifecycleGroup")}>
        {status === "idle" ? (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onBoot}
            title={t("topbar.bootTitle")}
          >
            <PlayIcon size={13} />
            <span>{t("topbar.boot")}</span>
          </button>
        ) : null}

        {status === "stopped" ? (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onBoot}
            title={t("topbar.restartStoppedTitle")}
          >
            <RotateCcwIcon size={13} />
            <span>{t("topbar.restart")}</span>
          </button>
        ) : null}

        {status === "error" || status === "unsupported" ? (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onBoot}
            title={t("topbar.retryBootTitle")}
          >
            <RotateCcwIcon size={13} />
            <span>{status === "unsupported" ? t("boot.checkAgain") : t("topbar.retryBoot")}</span>
          </button>
        ) : null}

        {status === "preflight" || status === "booting" ? (
          <>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={onCancelBoot}
              title={t("topbar.cancelTitle")}
            >
              <span>{t("topbar.cancelBoot")}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon btn-danger"
              onClick={onForceStop}
              aria-label={t("topbar.forceStop")}
              title={t("topbar.forceStopTitle")}
            >
              <ZapIcon size={14} />
            </button>
          </>
        ) : null}

        {status === "running" ? (
          <>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onSync}
              disabled={syncing}
              title={t("topbar.syncTitleRunning")}
            >
              <RefreshCwIcon size={13} className={syncing ? "is-spinning" : undefined} />
              <span>{syncing ? t("topbar.syncing") : t("topbar.sync")}</span>
            </button>
            <PowerMenu
              onPoweroff={onPoweroff}
              onRestart={onRestart}
              onForceStop={onForceStop}
            />
          </>
        ) : null}

        {status === "stopping" ? (
          <>
            <span className="stopping-pill" title={t("topbar.stoppingTitle")}>
              <span className="spinner spinner-sm" aria-hidden="true" />
              <span>{t("topbar.stopping")}</span>
            </span>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={onForceStop}
              title={t("topbar.forceStopTitle")}
            >
              <ZapIcon size={13} />
              <span>{t("topbar.forceStop")}</span>
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
