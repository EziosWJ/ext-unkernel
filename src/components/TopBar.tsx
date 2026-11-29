// The app's single command surface (spec 3.1): distro selection, the kernel
// lifecycle, shell/file/storage/settings actions and the status badge.
// Every handler is owned by App; this component only derives enabled states.
import type { DistroEntry } from "../runtime/distros";
import { MAX_SHELLS, type KernelSnapshotState } from "../runtime/kernelController";

/** The three dialogs wired here and built in Task 5. */
export type DialogKind = "files" | "storage" | "settings";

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

const STATUS_LABELS: Record<KernelSnapshotState["status"], string> = {
  idle: "Idle",
  preflight: "Checking",
  booting: "Booting",
  running: "Running",
  stopping: "Stopping",
  stopped: "Stopped",
  error: "Error",
  unsupported: "Unsupported",
};

export function statusLabel(status: KernelSnapshotState["status"]): string {
  return STATUS_LABELS[status];
}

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
      primaryLabel = "Cancel";
      primaryAction = onCancelBoot;
      primaryTitle = "Abort this boot; nothing keeps running.";
      break;
    case "stopping":
      primaryLabel = "Stopping…";
      primaryAction = () => {};
      primaryDisabled = true;
      primaryTitle = "Waiting for the guest to exit.";
      break;
    case "running":
      primaryLabel = "Restart";
      primaryAction = onRestart;
      primaryTitle = "Power off cleanly, then boot the selected distro again.";
      break;
    case "stopped":
    case "error":
      primaryLabel = "Restart";
      primaryAction = onBoot;
      primaryTitle = "Boot the selected distro again.";
      break;
    case "unsupported":
      primaryLabel = "Retry boot";
      primaryAction = onBoot;
      primaryTitle = "Check browser support again (nothing is downloaded before the check passes).";
      break;
    default:
      primaryLabel = "Boot Linux";
      primaryAction = onBoot;
      primaryTitle = "Download the kernel and distro on demand, then boot Linux.";
      break;
  }

  return (
    <header className="topbar">
      <div className="brand" title="Unkernel Linux — in-browser Linux VM">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">Unkernel Linux</span>
      </div>

      <div className="topbar-group">
        <label className="field">
          <span className="field-label">Distro</span>
          <select
            className="select"
            value={selectedDistroId}
            disabled={distroLocked}
            onChange={(event) => onSelectDistro(event.target.value)}
            title={
              distroLocked
                ? "Stop the instance before changing the distro."
                : "Choose the image the next boot loads."
            }
            aria-label="Linux distro"
          >
            {distros.map((distro) => (
              <option key={distro.id} value={distro.id} title={distro.description ?? ""}>
                {distro.name}
                {distro.builtin ? "" : " (remote)"}
              </option>
            ))}
          </select>
        </label>

        <div className="button-row" role="group" aria-label="Kernel lifecycle">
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
                ? "Run the guest's poweroff and wait up to 8 s for a clean exit."
                : "Available while the guest is running."
            }
          >
            Safe poweroff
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
            title="Last-resort stop: one short sync, then terminate the worker."
          >
            Force stop
          </button>
          <button
            type="button"
            className="btn"
            onClick={onSync}
            disabled={status !== "running" || syncing}
            title={
              status === "running"
                ? "Ask the guest to flush its file systems and persistent disks."
                : "Available while the guest is running."
            }
          >
            {syncing ? "Syncing…" : "Sync"}
          </button>
        </div>
      </div>

      <div className="topbar-spacer" aria-hidden="true" />

      <div className="button-row" role="group" aria-label="Workspace actions">
        <button
          type="button"
          className="btn btn-accent"
          onClick={onNewShell}
          disabled={!canOpenShell}
          title={
            status !== "running"
              ? "Start the Linux VM before opening a shell."
              : shellLimitReached
                ? `At most ${MAX_SHELLS} shells can be open at once; close one first.`
                : "Open a new PTY shell tab."
          }
        >
          + New shell
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("files")}
          disabled={status !== "running"}
          title={
            status === "running"
              ? "Browse the guest's directories, download and upload files."
              : "Start the Linux VM before browsing its files."
          }
        >
          Files
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("storage")}
          title="Inspect local storage, sync, export, import or reset the data disk."
        >
          Storage
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onOpenDialog("settings")}
          title="Image URLs, memory, Wisp networking, terminal font and diagnostics."
        >
          Settings
        </button>
      </div>

      <span
        className={`status-badge status-${status}${busy ? " is-busy" : ""}`}
        title={snapshot.detail}
        aria-live="polite"
      >
        <span className="status-dot" aria-hidden="true" />
        {statusLabel(status)}
      </span>
    </header>
  );
}
