// Data disk & storage dialog (spec 5.4 / Task 5): IndexedDB quota and
// persistence, the live disk mode, a manual vm.sync(), .kwsparse.gz export,
// and import/reset with an explicit inline confirmation. Import, reset and
// export-from-storage only run while no guest owns the disk.
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { kernelController, type KernelSnapshotState } from "../runtime/kernelController";
import type { Preferences } from "../runtime/preferences";
import {
  exportStoppedDataDisk,
  importDataDiskFile,
  resetStoredDataDisk,
  storageState,
  type StorageState,
} from "../runtime/storage";
import ModalFrame from "./ModalFrame";

export interface StorageDialogProps {
  snapshot: KernelSnapshotState;
  preferences: Preferences;
  onClose(): void;
}

interface Message {
  tone: "good" | "bad" | "info";
  text: string;
}

interface DiskMode {
  label: string;
  tone: string;
  detail: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(bytes: number | undefined | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

function describeDiskMode(snapshot: KernelSnapshotState, preferences: Preferences): DiskMode {
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  if (dataDisk) {
    if (dataDisk.mode === "snapshot") {
      return {
        label: "Snapshot (memory only)",
        tone: "tag-warn",
        detail:
          "Writes to /data stay in this instance's memory and are lost when it stops. " +
          "Another tab holds the one-tab disk lock, or the lock could not be acquired, so the " +
          "shared IndexedDB disk was not opened for writing.",
      };
    }
    if (dataDisk.mode === "persistent") {
      return {
        label: "Persistent",
        tone: "tag-good",
        detail:
          "Writes to /data are saved in the browser's IndexedDB (database kwdisk:kwdata-v1) and " +
          "survive reloads and restarts. Sync flushes the guest's file systems into it.",
      };
    }
    return {
      label: "Attached",
      tone: "",
      detail: "A /data disk is attached, but its persistence mode is not reported yet.",
    };
  }
  if (preferences.persistData) {
    return {
      label: "Persistent",
      tone: "tag-good",
      detail:
        "The IndexedDB /data disk is enabled. No instance is running, so the disk is closed and " +
        "opens again at the next boot.",
    };
  }
  return {
    label: "Disabled",
    tone: "tag-warn",
    detail:
      "Temporary mode: no /data disk is attached, so anything written inside the guest disappears " +
      "when it stops. Enable Persist /data in Settings before the next boot to keep changes.",
  };
}

function persistedLabel(storage: StorageState | null): string {
  if (!storage) return "Reading…";
  if (storage.persisted === undefined) return "Unavailable";
  return storage.persisted ? "Yes" : "No";
}

export default function StorageDialog({ snapshot, preferences, onClose }: StorageDialogProps) {
  const [storage, setStorage] = useState<StorageState | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<File | null>(null);
  const [pendingReset, setPendingReset] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const transferRef = useRef(false);

  const status = snapshot.status;
  const running = status === "running";
  const shuttingDown = status === "stopping";
  const booting = status === "preflight" || status === "booting";
  const lifecycleBusy = running || shuttingDown || booting;
  const canTouchStoredDisk = !lifecycleBusy;
  const storageUnavailable = storage !== null && storage.persisted === undefined;

  const refreshStorage = useCallback(async (ask = false) => {
    setStorageBusy(true);
    if (ask) setMessage(null);
    try {
      const next = await storageState(ask ? { ask: true } : {});
      setStorage(next);
      if (ask) {
        if (next.persisted === undefined) {
          setMessage({
            tone: "bad",
            text: "This browser has no navigator.storage.persist(), so persistence cannot be requested here.",
          });
        } else if (next.persisted) {
          setMessage({
            tone: "good",
            text: "Persistent storage granted: the data disk is exempt from best-effort eviction.",
          });
        } else {
          setMessage({
            tone: "bad",
            text: "The browser declined persistent storage; the data disk may be evicted under storage pressure.",
          });
        }
      }
    } catch (error) {
      setStorage({});
      setMessage({ tone: "bad", text: `Could not read storage state: ${errorMessage(error)}` });
    } finally {
      setStorageBusy(false);
    }
  }, []);

  useEffect(() => {
    void refreshStorage(false);
  }, [refreshStorage]);

  const handleSync = async () => {
    if (status !== "running" || syncing) return;
    setSyncing(true);
    setMessage(null);
    try {
      const ok = await kernelController.sync();
      setMessage(
        ok
          ? {
              tone: "good",
              text: "Guest file systems flushed: everything committed to /data reached persistent storage.",
            }
          : {
              tone: "bad",
              text: "The guest did not confirm a flush. Wait a moment and sync again before closing the window.",
            },
      );
    } catch (error) {
      setMessage({ tone: "bad", text: `Sync failed: ${errorMessage(error)}` });
    } finally {
      setSyncing(false);
    }
  };

  const handleExport = async () => {
    if (exporting || transferRef.current || shuttingDown || booting) return;
    transferRef.current = true;
    setExporting(true);
    setMessage(null);
    try {
      const result = running
        ? await kernelController.exportRunningDataDisk()
        : await exportStoppedDataDisk();
      setMessage({
        tone: "good",
        text: `Exported ${result.name} (${formatBytes(result.bytes)}, ${result.blocks} blocks). Keep it to restore the disk later.`,
      });
      await refreshStorage(false);
    } catch (error) {
      setMessage({ tone: "bad", text: `Export failed: ${errorMessage(error)}` });
    } finally {
      transferRef.current = false;
      setExporting(false);
    }
  };

  const handleImportPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    setPendingReset(false);
    setPendingImport(file);
    setMessage(null);
  };

  const confirmImport = async () => {
    const file = pendingImport;
    if (!file || transferRef.current) return;
    if (!canTouchStoredDisk) {
      setMessage({ tone: "bad", text: "Stop the VM first: importing replaces the stored disk and needs it closed." });
      return;
    }
    transferRef.current = true;
    setTransferBusy(true);
    setMessage(null);
    try {
      const result = await importDataDiskFile(file);
      setPendingImport(null);
      setMessage({
        tone: "good",
        text: `Imported ${file.name}: ${formatBytes(result.size)}, ${result.blocks} blocks. ${
          preferences.persistData
            ? "The next boot starts from this disk."
            : "Enable Persist /data in Settings before the next boot to actually use it."
        }`,
      });
      await refreshStorage(false);
    } catch (error) {
      setMessage({ tone: "bad", text: `Import failed: ${errorMessage(error)}` });
    } finally {
      transferRef.current = false;
      setTransferBusy(false);
    }
  };

  const confirmReset = async () => {
    if (transferRef.current) return;
    if (!canTouchStoredDisk) {
      setMessage({ tone: "bad", text: "Stop the VM first: resetting the disk needs it closed." });
      return;
    }
    transferRef.current = true;
    setTransferBusy(true);
    setMessage(null);
    try {
      await resetStoredDataDisk();
      setPendingReset(false);
      setMessage({
        tone: "good",
        text: "The stored data disk was reset. The next boot starts again from the bundled template.",
      });
      await refreshStorage(false);
    } catch (error) {
      setMessage({ tone: "bad", text: `Reset failed: ${errorMessage(error)}` });
    } finally {
      transferRef.current = false;
      setTransferBusy(false);
    }
  };

  const mode = describeDiskMode(snapshot, preferences);
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  const stoppedHint = canTouchStoredDisk
    ? null
    : shuttingDown
      ? "Stop the VM first — the guest is still shutting down."
      : booting
        ? "Stop the VM first — a boot is in progress."
        : "Stop the VM first — a running guest owns the disk.";

  return (
    <ModalFrame
      id="dialog-storage-title"
      title="Data disk & storage"
      subtitle="The writable /data disk lives in this browser's IndexedDB — no host storage is touched."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="modal-foot-note">Close other plugin tabs before import, reset or export.</span>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      {message ? (
        <p
          className={
            message.tone === "good"
              ? "dialog-note is-good"
              : message.tone === "bad"
                ? "dialog-error"
                : "dialog-note"
          }
          role={message.tone === "bad" ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}

      <section className="dialog-section" aria-labelledby="storage-quota-title">
        <div className="dialog-section-head">
          <h3 className="dialog-section-title" id="storage-quota-title">
            Browser storage
          </h3>
          <button
            type="button"
            className="btn btn-sm btn-quiet"
            disabled={storageBusy}
            onClick={() => void refreshStorage(false)}
          >
            {storageBusy ? "Reading…" : "Refresh estimate"}
          </button>
        </div>

        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-label">Usage</span>
            <span className="stat-value">{storage ? formatBytes(storage.usage) : "…"}</span>
            <span className="stat-detail">origin-wide, including the data disk</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Quota</span>
            <span className="stat-value">{storage ? formatBytes(storage.quota) : "…"}</span>
            <span className="stat-detail">browser allowance for this origin</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Persisted</span>
            <span className="stat-value">{persistedLabel(storage)}</span>
            <span className="stat-detail">
              {storage === null
                ? "reading the estimate…"
                : storage.persisted === true
                  ? "exempt from best-effort eviction"
                  : storage.persisted === undefined
                    ? "navigator.storage is unavailable"
                    : "may be evicted under pressure"}
            </span>
          </div>
        </div>

        <div className="button-row" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn btn-accent"
            disabled={storageBusy || storageUnavailable || storage?.persisted === true}
            onClick={() => void refreshStorage(true)}
            title={
              storage?.persisted === true
                ? "This origin is already persistent."
                : storageUnavailable
                  ? "This browser does not expose navigator.storage.persist()."
                  : "Ask the browser to keep this origin's data without eviction."
            }
          >
            Request persistent storage
          </button>
        </div>
        <p className="dialog-hint">
          Persistence is a hint to the browser, not a guarantee. In private windows IndexedDB can
          be disabled entirely, and the guest then runs without a writable /data disk.
        </p>
      </section>

      <section className="dialog-section" aria-labelledby="storage-disk-title">
        <h3 className="dialog-section-title" id="storage-disk-title">
          Runtime disk mode
        </h3>
        <div className="mode-line">
          <span className={`tag ${mode.tone}`.trim()}>{mode.label}</span>
          <span className="disk-meta">
            {dataDisk
              ? `disk ${dataDisk.index} · ${formatBytes(dataDisk.sizeBytes)} · ${
                  dataDisk.overlayBlocks ?? 0
                } overlay blocks`
              : "no /data disk attached"}
          </span>
        </div>
        <p className="dialog-hint">{mode.detail}</p>
        {snapshot.notice ? (
          <div className="dialog-notice is-warn" role="status">
            {snapshot.notice}
          </div>
        ) : null}

        <div className="button-row" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn"
            disabled={!running || syncing || exporting || transferBusy}
            onClick={() => void handleSync()}
            title={
              running
                ? "Flush the guest's file systems and persistent disks."
                : "Available while the VM runs."
            }
          >
            {syncing ? "Syncing…" : "Manual sync"}
          </button>
          {!running ? <span className="dialog-hint">Sync is available while the VM runs.</span> : null}
        </div>
      </section>

      <section className="dialog-section" aria-labelledby="storage-backup-title">
        <h3 className="dialog-section-title" id="storage-backup-title">
          Backup & restore
        </h3>
        <p className="dialog-hint">
          A backup is a <code>.kwsparse.gz</code> sparse archive of the whole /data disk. While the
          VM runs, export syncs first and reads the disk through the worker; while it is stopped,
          export opens the stored disk directly in this page.
        </p>
        <div className="button-row" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={exporting || syncing || transferBusy || shuttingDown || booting}
            onClick={() => void handleExport()}
            title={
              shuttingDown || booting
                ? "Wait until the instance is running or fully stopped."
                : running
                  ? "Sync, then export the running /data disk as .kwsparse.gz."
                  : "Open the stored /data disk and export it as .kwsparse.gz."
            }
          >
            {exporting ? "Exporting…" : "Export .kwsparse.gz"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={transferBusy || !canTouchStoredDisk}
            onClick={() => importInputRef.current?.click()}
            title={canTouchStoredDisk ? "Choose a .kwsparse.gz to replace the stored disk." : "Stop the VM first."}
          >
            Import .kwsparse.gz
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={transferBusy || !canTouchStoredDisk}
            onClick={() => {
              setPendingImport(null);
              setPendingReset(true);
              setMessage(null);
            }}
            title={canTouchStoredDisk ? "Delete the stored /data disk after confirming." : "Stop the VM first."}
          >
            Reset data disk
          </button>
          <input
            ref={importInputRef}
            className="visually-hidden"
            type="file"
            accept=".gz,.kwsparse,application/gzip,application/octet-stream"
            onChange={handleImportPick}
            tabIndex={-1}
            aria-hidden="true"
          />
        </div>
        {stoppedHint ? (
          <p className="dialog-hint is-warn">{stoppedHint}</p>
        ) : (
          <p className="dialog-hint">
            Import and reset replace the stored disk, so both require the VM to be stopped and ask
            for confirmation first.
          </p>
        )}

        {pendingImport ? (
          <div className="confirm-box" role="group" aria-label="Confirm data disk import">
            <p>
              <strong>Replace the stored /data disk with {pendingImport.name}?</strong> The current
              contents are discarded and cannot be recovered from this page. This cannot be undone.
            </p>
            <div className="button-row">
              <button
                type="button"
                className="btn btn-danger"
                disabled={transferBusy}
                onClick={() => void confirmImport()}
              >
                {transferBusy ? "Importing…" : "Import and replace"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={transferBusy}
                onClick={() => setPendingImport(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {pendingReset ? (
          <div className="confirm-box" role="group" aria-label="Confirm data disk reset">
            <p>
              <strong>Delete the stored /data disk?</strong> Every file saved under /data is
              discarded; the next boot starts from the bundled template. Export a backup first if
              you may need the data.
            </p>
            <div className="button-row">
              <button
                type="button"
                className="btn btn-danger"
                disabled={transferBusy}
                onClick={() => void confirmReset()}
              >
                {transferBusy ? "Resetting…" : "Reset stored disk"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={transferBusy}
                onClick={() => setPendingReset(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </ModalFrame>
  );
}
