// Guest file browser side panel: compact explorer optimized for 260-560px
// split/overlay sidebars, drag-and-drop uploads, batch actions, and inline/modal
// text editing.
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import {
  createDirectory,
  listDirectory,
  readPaths,
  removeEntries,
  renameEntry,
  uploadFile,
  type DirectoryEntry,
} from "../runtime/files";
import {
  ArrowUpIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  FolderIcon,
  FolderPlusIcon,
  LinkIcon,
  PencilIcon,
  PlayIcon,
  RefreshCwIcon,
  TrashIcon,
  UploadIcon,
} from "./Icons";
import TextEditorPanel from "./TextEditorPanel";

export interface FileBrowserPanelProps {
  /** The live kernel handle; null when no VM runs (renders friendly guidance). */
  vm: KernelHandle | null;
  /** Where browsing starts: "/home/user" for distro images, "/root" for BusyBox. */
  defaultDir: string;
  /** Current panel width in px (shows Modified column when >= 520). */
  panelWidth: number;
  onBoot(): void;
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

export default function FileBrowserPanel({
  vm,
  defaultDir,
  panelWidth,
  onBoot,
}: FileBrowserPanelProps) {
  const { t } = useI18n();
  const [currentDir, setCurrentDir] = useState(defaultDir);
  const [pathInput, setPathInput] = useState(defaultDir);
  const [pathEditing, setPathEditing] = useState(false);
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
  const prevVmRef = useRef<KernelHandle | null>(vm);

  const busy = managing || upload !== null || download !== null;
  const actionsDisabled = listing || busy;
  const showModified = panelWidth >= 520;

  useEffect(() => () => transferAbortRef.current?.abort(), [vm]);

  useEffect(() => {
    if (!vm) {
      setEditingEntry(null);
      setPathEditing(false);
    } else if (prevVmRef.current === null) {
      setCurrentDir(defaultDir);
      setPathInput(defaultDir);
    }
    prevVmRef.current = vm;
  }, [vm, defaultDir]);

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
    setPathEditing(false);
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
        message:
          uploaded === 1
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
    event.target.value = "";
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

  if (!vm) {
    return (
      <div className="panel-empty-state">
        <span className="panel-empty-icon" aria-hidden="true">
          <FolderIcon size={28} />
        </span>
        <strong className="panel-empty-title">{t("files.needsVmTitle")}</strong>
        <p className="panel-empty-desc">{t("files.needsVmBody")}</p>
        <button type="button" className="btn btn-sm btn-primary" onClick={onBoot}>
          <PlayIcon size={13} />
          <span>{t("files.bootNow")}</span>
        </button>
      </div>
    );
  }

  if (editingEntry) {
    return (
      <TextEditorPanel
        key={editingEntry.path}
        vm={vm}
        filePath={editingEntry.path}
        fileName={editingEntry.name}
        onSaved={refresh}
        onClose={() => setEditingEntry(null)}
      />
    );
  }

  const allSelected = entries.length > 0 && selectedPaths.size === entries.length;
  const transfer = upload ?? download;
  const bytes = upload?.sent ?? download?.received ?? 0;
  const total = transfer?.total ?? null;
  const percent =
    total === null
      ? undefined
      : total === 0
        ? 100
        : Math.min(100, Math.round((bytes / total) * 100));
  const crumbs = breadcrumbSegments(currentDir);
  const parentDisabled = busy || currentDir === "/";

  return (
    <div className="explorer-panel">
      <div className="explorer-header">
        <div className="explorer-crumb-row">
          <nav className="breadcrumbs" aria-label={t("files.breadcrumbsAria")}>
            {crumbs.map((crumb, index) => {
              const last = index === crumbs.length - 1;
              return (
                <Fragment key={crumb.path}>
                  {index > 0 ? (
                    <span className="crumb-sep" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  {last ? (
                    <span className="crumb is-current" aria-current="location" title={crumb.path}>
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

          <button
            type="button"
            className={`btn-icon-quiet${pathEditing ? " is-active" : ""}`}
            aria-label={t("files.editPath")}
            aria-expanded={pathEditing}
            title={t("files.editPath")}
            onClick={() => {
              setPathInput(currentDir);
              setPathEditing((current) => !current);
            }}
          >
            <PencilIcon size={13} />
          </button>
        </div>

        {pathEditing ? (
          <form className="path-form" onSubmit={handleGo}>
            <label className="visually-hidden" htmlFor="panel-files-path">
              {t("files.pathLabel")}
            </label>
            <input
              id="panel-files-path"
              className="input input-mono path-input"
              value={pathInput}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              placeholder="/home/user"
              onChange={(event) => setPathInput(event.target.value)}
              aria-invalid={listError !== null}
            />
            <button type="submit" className="btn btn-sm" disabled={busy}>
              {t("files.go")}
            </button>
          </form>
        ) : null}

        <div className="explorer-toolbar">
          <div className="explorer-tool-group">
            <button
              type="button"
              className="btn btn-sm btn-icon"
              disabled={parentDisabled}
              onClick={() => navigate(normalizePath("..", currentDir))}
              aria-label={t("files.parentTitle")}
              title={t("files.parentTitle")}
            >
              <ArrowUpIcon size={14} />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              disabled={actionsDisabled}
              aria-label={t("files.newFolder")}
              aria-expanded={action?.kind === "mkdir"}
              title={t("files.newFolder")}
              onClick={() =>
                openAction(action?.kind === "mkdir" ? null : { kind: "mkdir", name: "" })
              }
            >
              <FolderPlusIcon size={14} />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              disabled={busy}
              aria-label={t("files.upload")}
              title={t("files.uploadTitle", { dir: currentDir })}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon size={14} />
            </button>
            <button
              type="button"
              className={`btn btn-sm btn-icon${showHidden ? " is-active" : ""}`}
              disabled={actionsDisabled}
              aria-label={t("files.showHidden")}
              aria-pressed={showHidden}
              title={t("files.hiddenTitle")}
              onClick={() => setShowHidden((current) => !current)}
            >
              {showHidden ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              disabled={actionsDisabled}
              aria-label={t("files.refresh")}
              title={t("files.refreshTitle")}
              onClick={refresh}
            >
              <RefreshCwIcon size={14} className={listing ? "is-spinning" : undefined} />
            </button>
          </div>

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

        {selectedPaths.size > 0 ? (
          <div className="explorer-batch-bar">
            <span className="explorer-batch-count">
              {t("files.selectedCount", { count: selectedPaths.size })}
            </span>
            <div className="button-row">
              <button
                type="button"
                className="btn btn-sm"
                disabled={actionsDisabled}
                onClick={() => void handleDownload([...selectedPaths])}
              >
                <DownloadIcon size={13} />
                <span>.tar.gz</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={actionsDisabled}
                onClick={() => openAction({ kind: "delete", paths: [...selectedPaths] })}
              >
                <TrashIcon size={13} />
                <span>{t("files.delete")}</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {action?.kind === "delete" ? (
        <form
          className="confirm-box"
          onSubmit={handleFileAction}
          aria-labelledby="files-delete-confirm"
        >
          <p id="files-delete-confirm">
            {action.name
              ? t("files.confirmDeleteOne", { name: action.name })
              : t("files.confirmDeleteSelected", { count: action.paths.length })}
          </p>
          <div className="button-row">
            <button type="submit" className="btn btn-sm btn-danger" disabled={actionsDisabled}>
              {t("files.delete")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              autoFocus
              disabled={busy}
              onClick={() => openAction(null)}
            >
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
            {action.kind === "mkdir"
              ? t("files.folderName")
              : t("files.renameName", { name: action.entry.name })}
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
            <button type="submit" className="btn btn-sm btn-primary" disabled={actionsDisabled}>
              {t(action.kind === "mkdir" ? "files.create" : "files.rename")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => openAction(null)}
            >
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
                ? upload.count > 1
                  ? `${upload.index}/${upload.count}`
                  : t("files.uploading")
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
        <p
          className={notice.tone === "success" ? "dialog-note is-good" : "dialog-note"}
          role="status"
        >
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
            <span>{t("files.listing", { dir: currentDir })}</span>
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
          <div className="explorer-list-wrap">
            <div className="explorer-list-head">
              <input
                type="checkbox"
                aria-label={t("files.selectAll")}
                checked={allSelected}
                ref={(checkbox) => {
                  if (checkbox) checkbox.indeterminate = !allSelected && selectedPaths.size > 0;
                }}
                disabled={actionsDisabled}
                onChange={(event) => {
                  changeSelection(
                    new Set(event.target.checked ? entries.map(({ path }) => path) : []),
                  );
                }}
              />
              <span className="explorer-head-name">{t("common.name")}</span>
              {showModified ? (
                <span className="explorer-head-mtime">{t("common.modified")}</span>
              ) : null}
              <span className="explorer-head-size">{t("common.size")}</span>
            </div>

            <ul className="explorer-list" aria-label={t("files.caption", { dir: currentDir })}>
              {entries.map((entry) => {
                const navigable = entry.kind === "dir" || entry.kind === "symlink";
                const editable = entry.kind === "file";
                const selected = selectedPaths.has(entry.path);
                return (
                  <li
                    key={entry.path}
                    className={`explorer-row${selected ? " is-selected" : ""}`}
                  >
                    <input
                      type="checkbox"
                      aria-label={t("files.selectEntry", { name: entry.name })}
                      checked={selected}
                      disabled={actionsDisabled}
                      onChange={(event) => togglePath(entry.path, event.target.checked)}
                    />

                    {navigable || editable ? (
                      <button
                        type="button"
                        className="explorer-entry-btn"
                        disabled={actionsDisabled}
                        onClick={() => (editable ? setEditingEntry(entry) : navigate(entry.path))}
                        title={entry.name}
                      >
                        <span className={`file-icon is-${entry.kind}`} aria-hidden="true">
                          {entry.kind === "dir" ? (
                            <FolderIcon size={14} />
                          ) : entry.kind === "symlink" ? (
                            <LinkIcon size={14} />
                          ) : (
                            <FileTextIcon size={14} />
                          )}
                        </span>
                        <span className="explorer-entry-name">{entry.name}</span>
                      </button>
                    ) : (
                      <span className="explorer-entry-btn is-static" title={entry.name}>
                        <span className="file-icon is-other" aria-hidden="true">
                          <FileTextIcon size={14} />
                        </span>
                        <span className="explorer-entry-name">{entry.name}</span>
                      </span>
                    )}

                    {showModified ? (
                      <span className="explorer-entry-mtime">{formatTime(entry.mtime)}</span>
                    ) : null}

                    <span className="explorer-entry-size">
                      {entry.kind === "dir" ? "—" : formatBytes(entry.size)}
                    </span>

                    <div className="explorer-row-actions">
                      {entry.kind !== "other" ? (
                        <button
                          type="button"
                          className="btn-icon-quiet"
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
                          <DownloadIcon size={13} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn-icon-quiet"
                        disabled={actionsDisabled}
                        aria-label={t("files.renameAria", { name: entry.name })}
                        title={t("files.rename")}
                        onClick={() => openAction({ kind: "rename", entry, name: entry.name })}
                      >
                        <PencilIcon size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon-quiet is-danger"
                        disabled={actionsDisabled}
                        aria-label={t("files.deleteAria", { name: entry.name })}
                        title={t("files.delete")}
                        onClick={() =>
                          openAction({ kind: "delete", paths: [entry.path], name: entry.name })
                        }
                      >
                        <TrashIcon size={13} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <p className="panel-hint">{t("files.hint", { dir: currentDir })}</p>
        {dragging && !busy ? (
          <div className="drop-overlay file-drop-overlay" aria-hidden="true">
            {t("files.dropHere", { dir: currentDir })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
