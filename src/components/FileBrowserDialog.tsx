// Guest file browser (spec 5.3 / Task 5): browses the running guest's
// directories through one POSIX/BusyBox-safe vm.exec script (listDirectory),
// streams a file (or a whole folder as <name>.tar.gz) back to the browser with
// readPaths(), and streams host files into the current directory with
// uploadFile(). Bytes never linger in page memory beyond one download Blob.
import { Fragment, useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import { listDirectory, readPaths, uploadFile, type DirectoryEntry } from "../runtime/files";
import ModalFrame from "./ModalFrame";

export interface FileBrowserDialogProps {
  /** The live kernel handle; null when no VM runs (the dialog then explains why). */
  vm: KernelHandle | null;
  /** Where browsing starts: "/home/user" for distro images, "/root" for the BusyBox image. */
  defaultDir: string;
  onClose(): void;
}

interface UploadProgress {
  name: string;
  sent: number;
  total: number;
  index: number;
  count: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Absolute guest path from user input: resolves ".", "..", duplicate slashes and relative paths. */
function normalizePath(input: string, base: string): string {
  const raw = input.trim();
  if (!raw) return base;
  const absolute = raw.startsWith("/") ? raw : `${base.replace(/\/+$/, "")}/${raw}`;
  const parts: string[] = [];
  for (const segment of absolute.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.length > 0 ? `/${parts.join("/")}` : "/";
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

function formatTime(mtime: number | null): string {
  if (mtime === null || !Number.isFinite(mtime)) return "—";
  const date = new Date(mtime * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** Hand one Blob to the browser's downloader without keeping the object URL alive. */
function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  if (document.body) document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Breadcrumb segments: "/" plus one per path component. */
function breadcrumbSegments(path: string): { label: string; path: string }[] {
  const crumb = [{ label: "/", path: "/" }];
  if (path === "/") return crumb;
  let cursor = "";
  for (const part of path.split("/").slice(1)) {
    cursor += `/${part}`;
    crumb.push({ label: part, path: cursor });
  }
  return crumb;
}

export default function FileBrowserDialog({ vm, defaultDir, onClose }: FileBrowserDialogProps) {
  const { t } = useI18n();
  const [currentDir, setCurrentDir] = useState(defaultDir);
  const [pathInput, setPathInput] = useState(defaultDir);
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [listing, setListing] = useState(Boolean(vm));
  const [listError, setListError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadSeq = useRef(0);
  const transferRef = useRef(false);

  const transferBusy = busyPath !== null || upload !== null;

  // One listing per directory/visibility change, with the latest request only.
  useEffect(() => {
    if (!vm) return undefined;
    const seq = ++loadSeq.current;
    let cancelled = false;
    setListing(true);
    setListError(null);
    setEntries([]);
    void listDirectory(vm, currentDir, { showHidden })
      .then((list) => {
        if (cancelled || seq !== loadSeq.current) return;
        setEntries(list);
      })
      .catch((error: unknown) => {
        if (cancelled || seq !== loadSeq.current) return;
        setEntries([]);
        setListError(errorMessage(error));
      })
      .finally(() => {
        if (cancelled || seq !== loadSeq.current) return;
        setListing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [vm, currentDir, showHidden, reloadSeq]);

  const navigate = useCallback((dir: string) => {
    const next = normalizePath(dir, "/");
    setCurrentDir(next);
    setPathInput(next);
    setActionError(null);
    setNotice(null);
  }, []);

  const refresh = useCallback(() => {
    setReloadSeq((seq) => seq + 1);
  }, []);

  const handleGo = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (transferBusy) return;
    const next = normalizePath(pathInput, currentDir);
    navigate(next);
  };

  const handleDownload = async (entry: DirectoryEntry) => {
    if (!vm || transferRef.current) return;
    transferRef.current = true;
    setBusyPath(entry.path);
    setActionError(null);
    setNotice(null);
    try {
      // A single file comes back as-is; a directory (or symlink to one) is
      // packed by readPaths() as <name>.tar.gz.
      const result = await readPaths(vm, [entry.path]);
      saveBlob(result.blob, result.name);
      setNotice(
        t("files.downloaded", {
          name: result.name,
          size: formatBytes(result.blob.size),
        }),
      );
    } catch (error) {
      setActionError(
        t("files.downloadFailed", { name: entry.name, detail: errorMessage(error) }),
      );
    } finally {
      transferRef.current = false;
      setBusyPath(null);
    }
  };

  const handleUpload = async (files: File[]) => {
    if (!vm || files.length === 0 || transferRef.current) return;
    transferRef.current = true;
    setActionError(null);
    setNotice(null);
    const failures: string[] = [];
    let uploaded = 0;
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]!;
        const progress: UploadProgress = {
          name: file.name,
          sent: 0,
          total: file.size,
          index: index + 1,
          count: files.length,
        };
        setUpload({ ...progress });
        let lastPaint = 0;
        try {
          await uploadFile(vm, file, {
            dir: currentDir,
            onBytes: (sent) => {
              const now = performance.now();
              if (sent >= file.size || now - lastPaint > 80) {
                lastPaint = now;
                setUpload({ ...progress, sent });
              }
            },
          });
          uploaded += 1;
        } catch (error) {
          failures.push(errorMessage(error));
        }
      }
    } finally {
      transferRef.current = false;
      setUpload(null);
    }
    refresh();
    if (uploaded > 0) {
      setNotice(
        uploaded === 1
          ? t("files.uploadedOne", { dir: currentDir })
          : t("files.uploadedMany", { count: uploaded, dir: currentDir }),
      );
    }
    if (failures.length > 0) {
      setActionError(
        failures.length === 1
          ? t("files.uploadFailedOne", { detail: failures[0] })
          : t("files.uploadFailedMany", {
              count: failures.length,
              details: failures.join("; "),
            }),
      );
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // the same file can be picked again
    void handleUpload(files);
  };

  const percent = upload
    ? upload.total > 0
      ? Math.min(100, Math.round((upload.sent / upload.total) * 100))
      : 100
    : 0;
  const crumbs = breadcrumbSegments(currentDir);
  const parentDisabled = transferBusy || currentDir === "/";

  const footer = (
    <button type="button" className="btn" onClick={onClose}>
      {t("common.close")}
    </button>
  );

  if (!vm) {
    return (
      <ModalFrame
        id="dialog-files-title"
        title={t("files.title")}
        subtitle={t("files.subtitleNoVm")}
        size="lg"
        footer={footer}
        onClose={onClose}
      >
        <div className="dialog-empty">
          <strong>{t("files.needsVmTitle")}</strong>
          <p>{t("files.needsVmBody")}</p>
        </div>
      </ModalFrame>
    );
  }

  return (
    <ModalFrame
      id="dialog-files-title"
      title={t("files.title")}
      subtitle={t("files.subtitle")}
      size="lg"
      footer={footer}
      onClose={onClose}
    >
      <div className="file-toolbar">
        <nav className="breadcrumbs" aria-label={t("files.breadcrumbsAria")}>
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <Fragment key={crumb.path}>
                {index > 0 ? (
                  <span className="crumb-sep" aria-hidden="true">
                    ›
                  </span>
                ) : null}
                {last ? (
                  <span className="crumb is-current" aria-current="location">
                    {crumb.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="crumb"
                    disabled={transferBusy}
                    onClick={() => navigate(crumb.path)}
                    title={t("files.goTo", { path: crumb.path })}
                  >
                    {crumb.label}
                  </button>
                )}
              </Fragment>
            );
          })}
        </nav>
        <div className="button-row">
          <button
            type="button"
            className="btn btn-sm"
            disabled={parentDisabled}
            onClick={() => navigate(normalizePath("..", currentDir))}
            title={t("files.parentTitle")}
          >
            ..
          </button>
          <label className="checkbox-row" title={t("files.hiddenTitle")}>
            <input
              type="checkbox"
              checked={showHidden}
              disabled={listing || transferBusy}
              onChange={(event) => setShowHidden(event.target.checked)}
            />
            <span>{t("files.showHidden")}</span>
          </label>
          <button
            type="button"
            className="btn btn-sm"
            disabled={listing || transferBusy}
            onClick={refresh}
            title={t("files.refreshTitle")}
          >
            {listing ? t("files.refreshing") : t("files.refresh")}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-accent"
            disabled={transferBusy}
            onClick={() => fileInputRef.current?.click()}
            title={t("files.uploadTitle", { dir: currentDir })}
          >
            {t("files.upload")}
          </button>
          <input
            ref={fileInputRef}
            className="visually-hidden"
            type="file"
            multiple
            onChange={handleFileInput}
            tabIndex={-1}
            aria-hidden="true"
          />
        </div>
      </div>

      <form className="path-form" onSubmit={handleGo}>
        <label className="visually-hidden" htmlFor="dialog-files-path">
          {t("files.pathLabel")}
        </label>
        <input
          id="dialog-files-path"
          className="input input-mono path-input"
          value={pathInput}
          spellCheck={false}
          autoComplete="off"
          placeholder="/home/user"
          onChange={(event) => setPathInput(event.target.value)}
          aria-invalid={listError !== null}
        />
        <button type="submit" className="btn" disabled={transferBusy}>
          {t("files.go")}
        </button>
      </form>

      {upload ? (
        <div className="transfer-panel" role="status" aria-live="polite">
          <div className="transfer-head">
            <span className="transfer-name" title={upload.name}>
              {upload.name}
            </span>
            <span className="transfer-count">
              {upload.count > 1
                ? `${upload.index}/${upload.count}`
                : t("files.uploading")}
            </span>
          </div>
          <div
            className="transfer-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={t("files.progressAria")}
          >
            <div className="transfer-fill" style={{ width: `${percent}%` }} />
          </div>
          <div className="transfer-meta">
            {formatBytes(upload.sent)} / {formatBytes(upload.total)} · {percent}%
          </div>
        </div>
      ) : null}

      {listError ? (
        <p className="dialog-error" role="alert">
          {t("files.listErrorHint", { error: listError })}
        </p>
      ) : null}
      {actionError ? (
        <p className="dialog-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? (
        <p className="dialog-note is-good" role="status">
          {notice}
        </p>
      ) : null}

      {listing && entries.length === 0 ? (
        <div className="file-state">
          <span className="spinner spinner-sm" aria-hidden="true" />
          {t("files.listing", { dir: currentDir })}
        </div>
      ) : null}

      {!listing && !listError && entries.length === 0 ? (
        <div className="file-state">
          <span>
            {currentDir === "/"
              ? showHidden
                ? t("files.emptyRootHidden")
                : t("files.emptyRoot")
              : showHidden
                ? t("files.emptyDirHidden")
                : t("files.emptyDir")}
          </span>
        </div>
      ) : null}

      {entries.length > 0 ? (
        <div className="file-table-wrap">
          <table className="file-table">
            <caption className="visually-hidden">
              {t("files.caption", { dir: currentDir })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("common.name")}</th>
                <th scope="col">{t("common.size")}</th>
                <th scope="col">{t("common.modified")}</th>
                <th scope="col">
                  <span className="visually-hidden">{t("common.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const navigable = entry.kind === "dir" || entry.kind === "symlink";
                return (
                  <tr key={entry.path} className="file-row">
                    <td className="file-name-cell">
                      {navigable ? (
                        <button
                          type="button"
                          className="file-open"
                          disabled={transferBusy || listing}
                          onClick={() => navigate(entry.path)}
                          title={
                            entry.kind === "symlink"
                              ? t("files.symlinkTitle")
                              : t("files.dirTitle")
                          }
                        >
                          <span className={`file-icon is-${entry.kind}`} aria-hidden="true">
                            {entry.kind === "symlink" ? "↗" : "▸"}
                          </span>
                          <span className="file-name">{entry.name}</span>
                        </button>
                      ) : (
                        <span className="file-open is-static">
                          <span className={`file-icon is-${entry.kind}`} aria-hidden="true">
                            ·
                          </span>
                          <span className="file-name">{entry.name}</span>
                        </span>
                      )}
                    </td>
                    <td className="file-meta">
                      {entry.kind === "dir" ? "—" : formatBytes(entry.size)}
                    </td>
                    <td className="file-meta">{formatTime(entry.mtime)}</td>
                    <td className="file-actions">
                      {entry.kind === "other" ? null : (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={transferBusy || listing}
                          onClick={() => void handleDownload(entry)}
                          aria-label={
                            entry.kind === "dir"
                              ? t("files.downloadAriaDir", { name: entry.name })
                              : t("files.downloadAria", { name: entry.name })
                          }
                          title={
                            entry.kind === "dir"
                              ? t("files.downloadDirTitle")
                              : t("files.downloadFileTitle")
                          }
                        >
                          {busyPath === entry.path
                            ? t("files.preparing")
                            : entry.kind === "dir"
                              ? t("files.downloadTar")
                              : t("files.download")}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <p className="dialog-hint">{t("files.hint", { dir: currentDir })}</p>
    </ModalFrame>
  );
}
