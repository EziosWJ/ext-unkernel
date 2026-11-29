// The app's single command surface (spec 3.1): distro selection, the kernel
// lifecycle, workspace actions and the status badge.
// Every handler is owned by App; this component only derives enabled states.
import { distroDescription } from "../i18n/distroText";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/translate";
import type { DistroEntry } from "../runtime/distros";
import { MAX_SHELLS, type KernelSnapshotState } from "../runtime/kernelController";

export type DialogKind = "files" | "storage" | "settings" | "ports";

export interface TopBarProps {
  snapshot: KernelSnapshotState;
  /** Built-ins plus preferences.customDistros. */
  distros: readonly DistroEntry[];
  /** The resolved distro id (listDistros falls back when a custom id vanished). */
  selectedDistroId: string;
  /** A vm.sync() call is in flight. */
  syncing: boolean;
  onSelectDistro(id: string): void;
  onBoot(): void;
  onCancelBoot(): void;
  onRestart(): void;
  onPoweroff(): void;
  onForceStop(): void;
  onSync(): void;
  onNewShell(): void;
  onOpenDialog(kind: DialogKind): void;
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
  distros,
  selectedDistroId,
  syncing,
  onSelectDistro,
  onBoot,
  onCancelBoot,
  onRestart,
  onPoweroff,
  onForceStop,
  onSync,
  onNewShell,
  onOpenDialog,
}: TopBarProps) {
  const { t } = useI18n();
  const status = snapshot.status;
  const busy = status === "preflight" || status === "booting" || status === "stopping";
  const distroLocked = busy || status === "running";
  const shellLimitReached = snapshot.shells.length >= MAX_SHELLS;
  const canOpenShell = status === "running" && !shellLimitReached;

  // One primary lifecycle button, labelled for what it will do next.
  let primaryLabel: string;
  let primaryAction: () => void;
  let primaryDisabled = false;
  let primaryTitle: string;
  switch (status) {
    case "preflight":
    case "booting":
      primaryLabel = t("topbar.cancel");
      primaryAction = onCancelBoot;
      primaryTitle = t("topbar.cancelTitle");
      break;
    case "stopping":
      primaryLabel = t("topbar.stopping");
      primaryAction = () => {};
      primaryDisabled = true;
      primaryTitle = t("topbar.stoppingTitle");
      break;
    case "running":
      primaryLabel = t("topbar.restart");
      primaryAction = onRestart;
      primaryTitle = t("topbar.restartRunningTitle");
      break;
    case "stopped":
    case "error":
      primaryLabel = t("topbar.restart");
      primaryAction = onBoot;
      primaryTitle = t("topbar.restartStoppedTitle");
      break;
    case "unsupported":
      primaryLabel = t("topbar.retryBoot");
      primaryAction = onBoot;
      primaryTitle = t("topbar.retryBootTitle");
      break;
    default:
      primaryLabel = t("topbar.boot");
      primaryAction = onBoot;
      primaryTitle = t("topbar.bootTitle");
      break;
  }

  return (
    <header className="topbar">
      <div className="brand" title={t("topbar.brandTitle")}>
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">Unkernel Linux</span>
      </div>

      <div className="topbar-group">
        <label className="field">
          <span className="field-label">{t("topbar.distro")}</span>
          <select
            className="select"
            value={selectedDistroId}
            disabled={distroLocked}
            onChange={(event) => onSelectDistro(event.target.value)}
            title={
              distroLocked
                ? t("topbar.distroLockedTitle")
                : t("topbar.distroChooseTitle")
            }
            aria-label={t("topbar.distroAria")}
          >
            {distros.map((distro) => (
              <option
                key={distro.id}
                value={distro.id}
                title={distroDescription(distro, t) ?? ""}
              >
                {distro.name}
                {distro.builtin ? "" : t("topbar.remoteSuffix")}
              </option>
            ))}
          </select>
        </label>

        <div className="button-row" role="group" aria-label={t("topbar.lifecycleGroup")}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={primaryAction}
            disabled={primaryDisabled}
            title={primaryTitle}
          >
            {primaryLabel}
          </button>
          <button
            type="button"
            className="btn"
            onClick={onPoweroff}
            disabled={status !== "running"}
            title={
              status === "running"
                ? t("topbar.safePoweroffTitleRunning")
                : t("topbar.safePoweroffTitleIdle")
            }
          >
            {t("topbar.safePoweroff")}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onForceStop}
            disabled={
              status !== "running" &&
              status !== "booting" &&
              status !== "preflight" &&
              status !== "stopping"
            }
            title={t("topbar.forceStopTitle")}
          >
            {t("topbar.forceStop")}
          </button>
          <button
            type="button"
            className="btn"
            onClick={onSync}
            disabled={status !== "running" || syncing}
            title={
              status === "running" ? t("topbar.syncTitleRunning") : t("topbar.syncTitleIdle")
            }
          >
            {syncing ? t("topbar.syncing") : t("topbar.sync")}
          </button>
        </div>
      </div>

      <div className="topbar-spacer" aria-hidden="true" />

      <div className="button-row" role="group" aria-label={t("topbar.workspaceGroup")}>
        <button
          type="button"
          className="btn btn-accent"
          onClick={onNewShell}
          disabled={!canOpenShell}
          title={
            status !== "running"
              ? t("topbar.newShellTitleIdle")
              : shellLimitReached
                ? t("topbar.newShellTitleLimit", { max: MAX_SHELLS })
                : t("topbar.newShellTitle")
          }
        >
          {t("topbar.newShell")}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("files")}
          disabled={status !== "running"}
          title={
            status === "running" ? t("topbar.filesTitleRunning") : t("topbar.filesTitleIdle")
          }
        >
          {t("topbar.files")}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("ports")}
          disabled={status !== "running"}
          title={
            status === "running" ? t("topbar.portsTitleRunning") : t("topbar.portsTitleIdle")
          }
        >
          {t("topbar.ports")}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("storage")}
          title={t("topbar.storageTitle")}
        >
          {t("topbar.storage")}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("settings")}
          title={t("topbar.settingsTitle")}
        >
          {t("topbar.settings")}
        </button>
      </div>

      <span
        className={`status-badge status-${status}${busy ? " is-busy" : ""}`}
        title={status === "idle" ? t("kernel.initialDetail") : snapshot.detail}
        aria-live="polite"
      >
        <span className="status-dot" aria-hidden="true" />
        {t(STATUS_KEYS[status])}
      </span>
    </header>
  );
}
