import {
  Fragment, useCallback, useEffect, useRef, useState,
  type ChangeEvent, type DragEvent, type FormEvent,
} from "react";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import {
  createDirectory, listDirectory, readPaths, removeEntries, renameEntry, uploadFile,
  type DirectoryEntry,
} from "../runtime/files";
import ModalFrame from "./ModalFrame";
import TextEditorPanel from "./TextEditorPanel";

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

interface DownloadProgress {
  name: string;
  received: number;
  total: number | null;
}

type FileAction =
  | { kind: "mkdir"; name: string }
  | { kind: "rename"; entry: DirectoryEntry; name: string }
  | { kind: "delete"; paths: string[]; name?: string };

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
  const [editingEntry, setEditingEntry] = useState<DirectoryEntry | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [listing, setListing] = useState(Boolean(vm));
  const [listError, setListError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<FileAction | null>(null);
  const [managing, setManaging] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [download, setDownload] = useState<DownloadProgress | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "success" } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadSeq = useRef(0);
  const transferAbortRef = useRef<AbortController | null>(null);
  const dragDepth = useRef(0);

  const busy = managing || upload !== null || download !== null;
  const actionsDisabled = listing || busy;

  useEffect(() => () => transferAbortRef.current?.abort(), [vm]);

  // One listing per directory/visibility change, with the latest request only.
  useEffect(() => {
    setSelectedPaths(new Set());
    setAction(null);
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
    setEditingEntry(null);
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
    if (busy) return;
    const next = normalizePath(pathInput, currentDir);
    navigate(next);
  };

  const handleDownload = async (paths: string[]) => {
    if (!vm || actionsDisabled || transferAbortRef.current || paths.length === 0) return;
    const entry = paths.length === 1 ? entries.find(({ path }) => path === paths[0]) : undefined;
    const name = entry?.name ?? "files.tar.gz";
    const progress: DownloadProgress = {
      name: entry?.kind === "dir" ? `${name}.tar.gz` : name,
      received: 0,
      total: entry?.kind === "file" ? entry.size : null,
    };
    const controller = new AbortController();
    transferAbortRef.current = controller;
    setDownload(progress);
    setActionError(null);
    setNotice(null);
    let lastPaint = 0;
    try {
      const result = await readPaths(vm, paths, {
        signal: controller.signal,
        onBytes: (received) => {
          const now = performance.now();
          if (!controller.signal.aborted && (received === progress.total || now - lastPaint > 80)) {
            lastPaint = now;
            setDownload({ ...progress, received });
          }
        },
      });
      controller.signal.throwIfAborted();
      saveBlob(result.blob, result.name);
      setNotice({
        tone: "success",
        message: t("files.downloaded", {
          name: result.name,
          size: formatBytes(result.blob.size),
        }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        setNotice({ tone: "info", message: t("files.downloadCancelled") });
      } else {
        setActionError(t("files.downloadFailed", { name, detail: errorMessage(error) }));
      }
    } finally {
      transferAbortRef.current = null;
      setDownload(null);
    }
  };

  const handleUpload = async (files: File[]) => {
    if (!vm || busy || files.length === 0 || transferAbortRef.current) return;
    const controller = new AbortController();
    transferAbortRef.current = controller;
    setActionError(null);
    setNotice(null);
    const failures: string[] = [];
    let uploaded = 0;
    let cancelled = false;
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
        setUpload(progress);
        let lastPaint = 0;
        try {
          await uploadFile(vm, file, {
            dir: currentDir,
            signal: controller.signal,
            onBytes: (sent) => {
              const now = performance.now();
              if (!controller.signal.aborted && (sent >= file.size || now - lastPaint > 80)) {
                lastPaint = now;
                setUpload({ ...progress, sent });
              }
            },
          });
          uploaded += 1;
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            cancelled = true;
            break;
          }
          failures.push(errorMessage(error));
        }
      }
    } finally {
      transferAbortRef.current = null;
      setUpload(null);
    }
    refresh();
    if (cancelled) {
      setNotice({ tone: "info", message: t("files.uploadCancelled") });
    } else if (uploaded > 0) {
      setNotice({
        tone: "success",
        message: uploaded === 1
          ? t("files.uploadedOne", { dir: currentDir })
          : t("files.uploadedMany", { count: uploaded, dir: currentDir }),
      });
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

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? "none" : "copy";
  };

  const handleDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void handleUpload(Array.from(event.dataTransfer.files));
  };

  const openAction = (next: FileAction | null) => {
    setActionError(null);
    setNotice(null);
    setAction(next);
  };

  const handleFileAction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!vm || !action || actionsDisabled || transferAbortRef.current) return;
    setManaging(true);
    setActionError(null);
    setNotice(null);
    try {
      switch (action.kind) {
        case "mkdir":
          await createDirectory(vm, currentDir, action.name);
          break;
        case "rename":
          await renameEntry(vm, action.entry.path, action.name);
          break;
        case "delete":
          await removeEntries(vm, action.paths);
          break;
      }
      refresh();
    } catch (error) {
      setActionError(errorMessage(error));
      // A batch delete may have removed some entries before it failed.
      if (action.kind === "delete") refresh();
    } finally {
      setManaging(false);
    }
  };

  const changeSelection = (paths: Set<string>) => {
    setSelectedPaths(paths);
    if (action?.kind === "delete" && action.name === undefined) setAction(null);
  };

  const togglePath = (path: string, checked: boolean) => {
    const next = new Set(selectedPaths);
    if (checked) next.add(path);
    else next.delete(path);
    changeSelection(next);
  };

  const allSelected = entries.length > 0 && selectedPaths.size === entries.length;
  const transfer = upload ?? download;
  const bytes = upload?.sent ?? download?.received ?? 0;
  const total = transfer?.total ?? null;
  const percent = total === null
    ? undefined
    : total === 0 ? 100 : Math.min(100, Math.round((bytes / total) * 100));
  const crumbs = breadcrumbSegments(currentDir);
  const parentDisabled = busy || currentDir === "/";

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

  const content = editingEntry ? (
    <TextEditorPanel
      key={editingEntry.path}
      vm={vm}
      filePath={editingEntry.path}
      fileName={editingEntry.name}
      onSaved={refresh}
      onClose={() => setEditingEntry(null)}
    />
  ) : (
    <>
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
                    disabled={busy}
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
              disabled={actionsDisabled}
              onChange={(event) => setShowHidden(event.target.checked)}
            />
            <span>{t("files.showHidden")}</span>
          </label>
          <button
            type="button"
            className="btn btn-sm"
            disabled={actionsDisabled}
            onClick={refresh}
            title={t("files.refreshTitle")}
          >
            {listing ? t("files.refreshing") : t("files.refresh")}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-accent"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            title={t("files.uploadTitle", { dir: currentDir })}
          >
            {t("files.upload")}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={actionsDisabled}
            aria-expanded={action?.kind === "mkdir"}
            onClick={() => openAction(action?.kind === "mkdir" ? null : { kind: "mkdir", name: "" })}
          >
            {t("files.newFolder")}
          </button>
          {selectedPaths.size > 0 ? (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={actionsDisabled}
                onClick={() => void handleDownload([...selectedPaths])}
              >
                {t("files.downloadSelected")}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={actionsDisabled}
                onClick={() => openAction({ kind: "delete", paths: [...selectedPaths] })}
              >
                {t("files.deleteSelected")}
              </button>
            </>
          ) : null}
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
        <button type="submit" className="btn" disabled={busy}>
          {t("files.go")}
        </button>
      </form>

      {action?.kind === "delete" ? (
        <form className="confirm-box" onSubmit={handleFileAction} aria-labelledby="files-delete-confirm">
          <p id="files-delete-confirm">
            {action.name
              ? t("files.confirmDeleteOne", { name: action.name })
              : t("files.confirmDeleteSelected", { count: action.paths.length })}
          </p>
          <div className="button-row">
            <button type="submit" className="btn btn-sm btn-danger" disabled={actionsDisabled}>
              {t("files.delete")}
            </button>
            <button type="button" className="btn btn-sm" autoFocus disabled={busy} onClick={() => openAction(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : action ? (
        <form
          key={action.kind === "rename" ? action.entry.path : "mkdir"}
          className="file-edit-form"
          onSubmit={handleFileAction}
        >
          <label htmlFor="files-edit-name">
            {action.kind === "mkdir" ? t("files.folderName") : t("files.renameName", { name: action.entry.name })}
          </label>
          <div className="file-edit-controls">
            <input
              id="files-edit-name"
              className="input input-mono"
              value={action.name}
              onChange={(event) => setAction({ ...action, name: event.target.value })}
              disabled={busy}
              autoFocus
              required
              spellCheck={false}
              autoComplete="off"
            />
            <button type="submit" className="btn btn-sm btn-accent" disabled={actionsDisabled}>
              {t(action.kind === "mkdir" ? "files.create" : "files.rename")}
            </button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => openAction(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {transfer ? (
        <div className="transfer-panel">
          <div className="transfer-head">
            <span className="transfer-name" title={transfer.name}>
              {transfer.name}
            </span>
            <span className="transfer-count">
              {upload
                ? upload.count > 1 ? `${upload.index}/${upload.count}` : t("files.uploading")
                : t("files.downloading")}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => transferAbortRef.current?.abort()}
            >
              {t("common.cancel")}
            </button>
          </div>
          <div
            className="transfer-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={t(upload ? "files.progressAria" : "files.downloadProgressAria")}
          >
            <div
              className={percent === undefined ? "transfer-fill is-indeterminate" : "transfer-fill"}
              style={percent === undefined ? undefined : { width: `${percent}%` }}
            />
          </div>
          <div className="transfer-meta">
            {total === null
              ? t("files.bytesReceived", { size: formatBytes(bytes) })
              : `${formatBytes(bytes)} / ${formatBytes(total)} · ${percent}%`}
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
        <p className={notice.tone === "success" ? "dialog-note is-good" : "dialog-note"} role="status">
          {notice.message}
        </p>
      ) : null}

      <div
        className="file-drop-area"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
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
                  <th scope="col" className="file-select-cell">
                    <input
                      type="checkbox"
                      aria-label={t("files.selectAll")}
                      checked={allSelected}
                      ref={(checkbox) => {
                        if (checkbox) checkbox.indeterminate = !allSelected && selectedPaths.size > 0;
                      }}
                      disabled={actionsDisabled}
                      onChange={(event) => {
                        changeSelection(new Set(event.target.checked ? entries.map(({ path }) => path) : []));
                      }}
                    />
                  </th>
                  <th scope="col">{t("common.name")}</th>
                  <th scope="col" className="file-size-col">{t("common.size")}</th>
                  <th scope="col" className="file-modified-col">{t("common.modified")}</th>
                  <th scope="col" className="file-actions-col">
                    <span className="visually-hidden">{t("common.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const navigable = entry.kind === "dir" || entry.kind === "symlink";
                  const editable = entry.kind === "file";
                  return (
                    <tr key={entry.path} className="file-row">
                      <td className="file-select-cell">
                        <input
                          type="checkbox"
                          aria-label={t("files.selectEntry", { name: entry.name })}
                          checked={selectedPaths.has(entry.path)}
                          disabled={actionsDisabled}
                          onChange={(event) => togglePath(entry.path, event.target.checked)}
                        />
                      </td>
                      <td className="file-name-cell">
                        {navigable || editable ? (
                          <button
                            type="button"
                            className="file-open"
                            disabled={actionsDisabled}
                            onClick={() => editable ? setEditingEntry(entry) : navigate(entry.path)}
                            title={
                              editable ? t("files.editor.open")
                                : entry.kind === "symlink" ? t("files.symlinkTitle") : t("files.dirTitle")
                            }
                          >
                            <span className={`file-icon is-${entry.kind}`} aria-hidden="true">
                              {editable ? "·" : entry.kind === "symlink" ? "↗" : "▸"}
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
                            disabled={actionsDisabled}
                            onClick={() => void handleDownload([entry.path])}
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
                            {entry.kind === "dir" ? t("files.downloadTar") : t("files.download")}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={actionsDisabled}
                          aria-label={t("files.renameAria", { name: entry.name })}
                          onClick={() => openAction({ kind: "rename", entry, name: entry.name })}
                        >
                          {t("files.rename")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={actionsDisabled}
                          aria-label={t("files.deleteAria", { name: entry.name })}
                          onClick={() => openAction({ kind: "delete", paths: [entry.path], name: entry.name })}
                        >
                          {t("files.delete")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="dialog-hint">{t("files.hint", { dir: currentDir })}</p>
        {dragging && !busy ? (
          <div className="drop-overlay file-drop-overlay" aria-hidden="true">
            {t("files.dropHere", { dir: currentDir })}
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <ModalFrame
      id="dialog-files-title"
      title={t("files.title")}
      subtitle={editingEntry ? undefined : t("files.subtitle")}
      size="lg"
      footer={footer}
      onClose={onClose}
    >
      {content}
    </ModalFrame>
  );
}
