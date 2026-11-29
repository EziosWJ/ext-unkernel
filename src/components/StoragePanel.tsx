// Data disk & storage side panel: browser quota progress bar, live disk mode,
// manual vm.sync(), and vertically stacked .kwsparse.gz backup/import/reset.
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { TFunction } from "../i18n/translate";
import { kernelController, type KernelSnapshotState } from "../runtime/kernelController";
import type { Preferences } from "../runtime/preferences";
import {
  exportStoppedDataDisk,
  importDataDiskFile,
  resetStoredDataDisk,
  storageState,
  type StorageState,
} from "../runtime/storage";
import { DownloadIcon, RefreshCwIcon, TrashIcon, UploadIcon } from "./Icons";

export interface StoragePanelProps {
  snapshot: KernelSnapshotState;
  preferences: Preferences;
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

function describeDiskMode(
  snapshot: KernelSnapshotState,
  preferences: Preferences,
  t: TFunction,
): DiskMode {
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  if (dataDisk) {
    if (dataDisk.mode === "snapshot") {
      return {
        label: t("storage.mode.snapshot.label"),
        tone: "tag-warn",
        detail: t("storage.mode.snapshot.detail"),
      };
    }
    if (dataDisk.mode === "persistent") {
      return {
        label: t("storage.mode.persistent.label"),
        tone: "tag-good",
        detail: t("storage.mode.persistent.detail"),
      };
    }
    return {
      label: t("storage.mode.attached.label"),
      tone: "",
      detail: t("storage.mode.attached.detail"),
    };
  }
  if (preferences.persistData) {
    return {
      label: t("storage.mode.persistent.label"),
      tone: "tag-good",
      detail: t("storage.mode.enabled.detail"),
    };
  }
  return {
    label: t("storage.mode.disabled.label"),
    tone: "tag-warn",
    detail: t("storage.mode.disabled.detail"),
  };
}

export default function StoragePanel({ snapshot, preferences }: StoragePanelProps) {
  const { t } = useI18n();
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

  const refreshStorage = useCallback(
    async (ask = false) => {
      setStorageBusy(true);
      if (ask) setMessage(null);
      try {
        const next = await storageState(ask ? { ask: true } : {});
        setStorage(next);
        if (ask) {
          if (next.persisted === undefined) {
            setMessage({ tone: "bad", text: t("storage.msg.persistUnsupported") });
          } else if (next.persisted) {
            setMessage({ tone: "good", text: t("storage.msg.persistGranted") });
          } else {
            setMessage({ tone: "bad", text: t("storage.msg.persistDeclined") });
          }
        }
      } catch (error) {
        setStorage({});
        setMessage({
          tone: "bad",
          text: t("storage.msg.storageReadFailed", { detail: errorMessage(error) }),
        });
      } finally {
        setStorageBusy(false);
      }
    },
    [t],
  );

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
          ? { tone: "good", text: t("storage.msg.syncOk") }
          : { tone: "bad", text: t("storage.msg.syncNoConfirm") },
      );
    } catch (error) {
      setMessage({
        tone: "bad",
        text: t("storage.msg.syncFailed", { detail: errorMessage(error) }),
      });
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
        text: t("storage.msg.exported", {
          name: result.name,
          size: formatBytes(result.bytes),
          blocks: result.blocks,
        }),
      });
      await refreshStorage(false);
    } catch (error) {
      setMessage({
        tone: "bad",
        text: t("storage.msg.exportFailed", { detail: errorMessage(error) }),
      });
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
      setMessage({ tone: "bad", text: t("storage.msg.importStopped") });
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
        text: `${t("storage.msg.imported", {
          name: file.name,
          size: formatBytes(result.size),
          blocks: result.blocks,
        })} ${
          preferences.persistData
            ? t("storage.msg.importedPersist")
            : t("storage.msg.importedTemporary")
        }`,
      });
      await refreshStorage(false);
    } catch (error) {
      setMessage({
        tone: "bad",
        text: t("storage.msg.importFailed", { detail: errorMessage(error) }),
      });
    } finally {
      transferRef.current = false;
      setTransferBusy(false);
    }
  };

  const confirmReset = async () => {
    if (transferRef.current) return;
    if (!canTouchStoredDisk) {
      setMessage({ tone: "bad", text: t("storage.msg.resetStopped") });
      return;
    }
    transferRef.current = true;
    setTransferBusy(true);
    setMessage(null);
    try {
      await resetStoredDataDisk();
      setPendingReset(false);
      setMessage({ tone: "good", text: t("storage.msg.resetDone") });
      await refreshStorage(false);
    } catch (error) {
      setMessage({
        tone: "bad",
        text: t("storage.msg.resetFailed", { detail: errorMessage(error) }),
      });
    } finally {
      transferRef.current = false;
      setTransferBusy(false);
    }
  };

  const mode = describeDiskMode(snapshot, preferences, t);
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  const stoppedHint = canTouchStoredDisk
    ? null
    : shuttingDown
      ? t("storage.backup.stoppedShuttingDown")
      : booting
        ? t("storage.backup.stoppedBooting")
        : t("storage.backup.stoppedRunning");

  const usage = storage?.usage ?? 0;
  const quota = storage?.quota ?? 0;
  const usagePct =
    storage?.usage !== undefined && storage?.quota && storage.quota > 0
      ? Math.min(100, Math.max(2, Math.round((usage / quota) * 100)))
      : 0;

  return (
    <div className="storage-panel">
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

      <section className="panel-card" aria-labelledby="storage-quota-title">
        <div className="panel-card-head">
          <h3 className="panel-card-title" id="storage-quota-title">
            {t("storage.quota.title")}
          </h3>
          <button
            type="button"
            className="btn-icon-quiet"
            disabled={storageBusy}
            aria-label={t("storage.quota.refresh")}
            title={t("storage.quota.refresh")}
            onClick={() => void refreshStorage(false)}
          >
            <RefreshCwIcon size={13} className={storageBusy ? "is-spinning" : undefined} />
          </button>
        </div>

        <div className="quota-summary">
          <span className="quota-ratio">
            {storage
              ? t("storage.quota.ratio", {
                  used: formatBytes(storage.usage),
                  total: formatBytes(storage.quota),
                })
              : "…"}
          </span>
          <span
            className={`tag ${
              storage?.persisted === true
                ? "tag-good"
                : storage?.persisted === false
                  ? "tag-warn"
                  : ""
            }`.trim()}
          >
            {storage === null
              ? t("storage.persisted.reading")
              : storage.persisted === true
                ? t("storage.quota.protected")
                : storage.persisted === undefined
                  ? t("storage.persisted.unavailable")
                  : t("storage.quota.evictable")}
          </span>
        </div>

        <div className="quota-bar" aria-hidden="true">
          <div className="quota-bar-fill" style={{ width: `${usagePct}%` }} />
        </div>

        <button
          type="button"
          className="btn btn-sm btn-block"
          disabled={storageBusy || storageUnavailable || storage?.persisted === true}
          onClick={() => void refreshStorage(true)}
          title={
            storage?.persisted === true
              ? t("storage.quota.requestAlready")
              : storageUnavailable
                ? t("storage.quota.requestUnsupported")
                : t("storage.quota.requestTitle")
          }
        >
          {t("storage.quota.request")}
        </button>
        <p className="panel-hint">{t("storage.quota.hint")}</p>
      </section>

      <section className="panel-card" aria-labelledby="storage-disk-title">
        <div className="panel-card-head">
          <h3 className="panel-card-title" id="storage-disk-title">
            {t("storage.disk.title")}
          </h3>
          <span className={`tag ${mode.tone}`.trim()}>{mode.label}</span>
        </div>

        <p className="disk-meta">
          {dataDisk
            ? t("storage.disk.meta", {
                index: dataDisk.index,
                size: formatBytes(dataDisk.sizeBytes),
                blocks: dataDisk.overlayBlocks ?? 0,
              })
            : t("storage.disk.none")}
        </p>
        <p className="panel-hint">{mode.detail}</p>

        {snapshot.notice ? (
          <div className="dialog-notice is-warn" role="status">
            {snapshot.notice}
          </div>
        ) : null}

        <button
          type="button"
          className="btn btn-sm btn-block"
          disabled={!running || syncing || exporting || transferBusy}
          onClick={() => void handleSync()}
          title={
            running ? t("storage.disk.syncTitleRunning") : t("storage.disk.syncTitleIdle")
          }
        >
          <RefreshCwIcon size={13} className={syncing ? "is-spinning" : undefined} />
          <span>{syncing ? t("storage.disk.syncing") : t("storage.disk.sync")}</span>
        </button>
        {!running ? <p className="panel-hint">{t("storage.disk.syncNotRunning")}</p> : null}
      </section>

      <section className="panel-card" aria-labelledby="storage-backup-title">
        <h3 className="panel-card-title" id="storage-backup-title">
          {t("storage.backup.title")}
        </h3>
        <p className="panel-hint">{t("storage.backup.hint")}</p>

        <div className="storage-action-stack">
          <button
            type="button"
            className="btn btn-sm btn-primary btn-block"
            disabled={exporting || syncing || transferBusy || shuttingDown || booting}
            onClick={() => void handleExport()}
            title={
              shuttingDown || booting
                ? t("storage.backup.exportTitleWait")
                : running
                  ? t("storage.backup.exportTitleRunning")
                  : t("storage.backup.exportTitleStopped")
            }
          >
            <DownloadIcon size={13} />
            <span>
              {exporting ? t("storage.backup.exporting") : t("storage.backup.export")}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-block"
            disabled={transferBusy || !canTouchStoredDisk}
            onClick={() => importInputRef.current?.click()}
            title={
              canTouchStoredDisk ? t("storage.backup.importTitle") : t("storage.backup.stopFirst")
            }
          >
            <UploadIcon size={13} />
            <span>{t("storage.backup.import")}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-danger btn-block"
            disabled={transferBusy || !canTouchStoredDisk}
            onClick={() => {
              setPendingImport(null);
              setPendingReset(true);
              setMessage(null);
            }}
            title={
              canTouchStoredDisk ? t("storage.backup.resetTitle") : t("storage.backup.stopFirst")
            }
          >
            <TrashIcon size={13} />
            <span>{t("storage.backup.reset")}</span>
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
          <p className="panel-hint is-warn">{stoppedHint}</p>
        ) : (
          <p className="panel-hint">{t("storage.backup.replaceHint")}</p>
        )}

        {pendingImport ? (
          <div
            className="confirm-box"
            role="group"
            aria-label={t("storage.confirm.importGroup")}
          >
            <p>
              <strong>
                {t("storage.confirm.importTitle", { name: pendingImport.name })}
              </strong>{" "}
              {t("storage.confirm.importBody")}
            </p>
            <div className="button-row">
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={transferBusy}
                onClick={() => void confirmImport()}
              >
                {transferBusy
                  ? t("storage.confirm.importing")
                  : t("storage.confirm.importAction")}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={transferBusy}
                onClick={() => setPendingImport(null)}
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        ) : null}

        {pendingReset ? (
          <div
            className="confirm-box"
            role="group"
            aria-label={t("storage.confirm.resetGroup")}
          >
            <p>
              <strong>{t("storage.confirm.resetTitle")}</strong>{" "}
              {t("storage.confirm.resetBody")}
            </p>
            <div className="button-row">
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={transferBusy}
                onClick={() => void confirmReset()}
              >
                {transferBusy
                  ? t("storage.confirm.resetting")
                  : t("storage.confirm.resetAction")}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={transferBusy}
                onClick={() => setPendingReset(false)}
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
