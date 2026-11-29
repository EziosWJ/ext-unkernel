// The running workspace: one @wterm/dom terminal per tab (console plus PTY
// shells), all kept mounted so each tab keeps its own scrollback, with only the
// active one painted. A ResizeObserver fits the grid and forwards cols/rows to
// vm.resize() / pty.resize() through the controller. Dropping files on the
// workspace streams them into the guest's ~/Downloads (spec 5.3).
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import type { SearchState, WTerm } from "@wterm/dom";
import type { WorkerKernel } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import { copyTextToClipboard, createOsc52Parser, readTextFromClipboard } from "../runtime/clipboard";
import type { KernelController } from "../runtime/kernelController";
import { uploadFile } from "../runtime/files";
import type { TerminalRenderer } from "../runtime/preferences";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClipboardIcon,
  CloseIcon,
  CopyIcon,
  SearchIcon,
} from "./Icons";
import TerminalTabs, { type TerminalTabInfo, type TerminalTabsProps } from "./TerminalTabs";

export type ToastTone = "info" | "success" | "error";

export interface TerminalViewProps extends Omit<TerminalTabsProps, "actions"> {
  controller: KernelController;
  /** Terminal font size from preferences.terminalFontSize. */
  fontSize: number;
  terminalRenderer: TerminalRenderer;
  shortcutsEnabled: boolean;
  /** The live kernel handle, for streaming uploads. */
  vm: WorkerKernel | null;
  /** The active pane's new grid size (used to size the next shell). */
  onActiveSize?: (cols: number, rows: number) => void;
  onToast: (message: string, tone?: ToastTone) => void;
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

function hasFileDrag(event: DragEvent<HTMLElement>): boolean {
  try {
    return Array.from(event.dataTransfer?.types ?? []).includes("Files");
  } catch {
    return false;
  }
}

/** Font size in CSS pixels drives both the cell font and its row height. */
function fontVariables(fontSize: number): CSSProperties {
  return {
    "--term-font-size": `${fontSize}px`,
    "--term-row-height": `${Math.round(fontSize * 1.25)}px`,
  } as CSSProperties;
}

interface TerminalPaneProps {
  controller: KernelController;
  tab: TerminalTabInfo;
  active: boolean;
  fontSize: number;
  terminalRenderer: TerminalRenderer;
  registerTerminal(id: string, term: WTerm | null): void;
  onClipboardWrite(text: string): void;
  onActiveSize?: (cols: number, rows: number) => void;
  onError?: (message: string) => void;
}

function TerminalPane({
  controller, tab, active, fontSize, terminalRenderer, registerTerminal,
  onClipboardWrite, onActiveSize, onError,
}: TerminalPaneProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<WTerm | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Keep the renderer for the lifetime of this pane so settings changes preserve scrollback.
  const [renderer] = useState(terminalRenderer);

  const activeRef = useRef(active);
  activeRef.current = active;
  const onActiveSizeRef = useRef(onActiveSize);
  onActiveSizeRef.current = onActiveSize;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const fontSizeRef = useRef(fontSize);
  fontSizeRef.current = fontSize;
  const tRef = useRef(t);
  tRef.current = t;
  const onClipboardWriteRef = useRef(onClipboardWrite);
  onClipboardWriteRef.current = onClipboardWrite;

  const isShell = tab.kind === "shell";
  const tabId = tab.id;

  // One WTerm instance per tab for as long as the tab exists: history, live
  // output and scroll position therefore survive switching tabs.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let current: WTerm | null = null;
    let unsubscribe: (() => void) | null = null;
    let observer: ResizeObserver | null = null;
    let raf = 0;
    let lastCols = 0;
    let lastRows = 0;
    let replayingHistory = true;
    const parsedWrites = new Set<string>();
    const osc52 = createOsc52Parser((text) => {
      parsedWrites.add(text);
      onClipboardWriteRef.current(text);
    });

    host.style.setProperty("--term-font-size", `${fontSizeRef.current}px`);
    host.style.setProperty("--term-row-height", `${Math.round(fontSizeRef.current * 1.25)}px`);

    const sendInput = (data: string): void => {
      if (!data) return;
      if (isShell) {
        void controller.writeShell(tabId, data).catch(() => {});
      } else {
        controller.writeConsole(data);
      }
    };

    const applySize = (): void => {
      if (!current || disposed) return;
      const cols = Math.max(1, current.cols);
      const rows = Math.max(1, current.rows);
      if (cols === lastCols && rows === lastRows) {
        if (activeRef.current) onActiveSizeRef.current?.(cols, rows);
        return;
      }
      lastCols = cols;
      lastRows = rows;
      if (isShell) controller.resizeShell(tabId, cols, rows);
      else controller.resizeConsole(cols, rows);
      if (activeRef.current) onActiveSizeRef.current?.(cols, rows);
    };

    const scheduleFit = (): void => {
      if (raf || disposed) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (disposed || !current) return;
        current.fit();
        applySize();
      });
    };

    void (async () => {
      try {
        const { WTerm } = await import("@wterm/dom");
        if (disposed) return;
        current = new WTerm(host, {
          autoResize: true,
          renderer,
          renderingPaused: !activeRef.current,
          scrollbackLines: 2000,
          onData: sendInput,
          onResize: applySize,
          onClipboardWrite: (text) => {
            if (!disposed && !replayingHistory && !parsedWrites.has(text)) {
              onClipboardWriteRef.current(text);
            }
          },
        });
        termRef.current = current;
        await current.init();
        if (disposed) return; // cleanup already destroyed this instance (or will never see it)

        // History + live stream in one synchronous block: no byte is lost or
        // replayed between the two calls.
        const term = current;
        term.write(isShell ? controller.getShellHistory(tabId) : controller.getConsoleHistory());
        replayingHistory = false;
        const writeLive = (bytes: Uint8Array) => {
          try {
            osc52.push(bytes);
            term.write(bytes);
          } finally {
            // WTerm delivers clipboard callbacks synchronously during write().
            parsedWrites.clear();
          }
        };
        unsubscribe = isShell
          ? controller.subscribeShell(tabId, writeLive)
          : controller.subscribeConsole(writeLive);
        term.setRenderingPaused(!activeRef.current);
        registerTerminal(tabId, term);

        observer = new ResizeObserver(() => scheduleFit());
        observer.observe(host);
        scheduleFit();

        if (activeRef.current) {
          requestAnimationFrame(() => {
            if (!disposed && activeRef.current) current?.focus();
          });
        }
      } catch (err) {
        if (disposed) return;
        const message = errorMessage(err);
        setError(message);
        onErrorRef.current?.(
          tRef.current("terminal.toastFailed", { label: tab.label, detail: message }),
        );
      }
    })();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      observer?.disconnect();
      unsubscribe?.();
      osc52.reset();
      const instance = current ?? termRef.current;
      termRef.current = null;
      registerTerminal(tabId, null);
      instance?.destroy();
    };
  }, [controller, isShell, tabId, registerTerminal, renderer]);

  // Preference changes re-measure without restarting the terminal.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.style.setProperty("--term-font-size", `${fontSize}px`);
    host.style.setProperty("--term-row-height", `${Math.round(fontSize * 1.25)}px`);
    const frame = requestAnimationFrame(() => termRef.current?.fit());
    return () => cancelAnimationFrame(frame);
  }, [fontSize]);

  // Paused panes keep parsing output; the active pane repaints and takes focus.
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.setRenderingPaused(!active);
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      term.fit();
      term.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return (
    <div
      className="terminal-pane"
      id={`pane-${tab.id}`}
      role="tabpanel"
      aria-labelledby={`tab-${tab.id}`}
      data-active={active}
      aria-hidden={!active}
    >
      <div
        ref={hostRef}
        className="terminal-host"
        style={fontVariables(fontSize)}
        aria-label={
          isShell
            ? t("terminal.paneAriaShell", { label: tab.label })
            : t("terminal.paneAriaConsole")
        }
      />
      {error ? (
        <div className="terminal-error" role="alert">
          {t("terminal.failedToStart", { detail: error })}
        </div>
      ) : null}
    </div>
  );
}

export default function TerminalView({
  controller,
  fontSize,
  terminalRenderer,
  shortcutsEnabled,
  vm,
  onActiveSize,
  onToast,
  ...tabProps
}: TerminalViewProps) {
  const { t } = useI18n();
  const { tabs, activeTab } = tabProps;
  const [terminals, setTerminals] = useState(() => new Map<string, WTerm>());
  const registerTerminal = useCallback((id: string, term: WTerm | null) => {
    setTerminals((current) => {
      if (!term && !current.has(id)) return current;
      const updated = new Map(current);
      if (term) updated.set(id, term);
      else updated.delete(id);
      return updated;
    });
  }, []);
  const activeTerm = terminals.get(activeTab);
  const activeTermRef = useRef<WTerm | undefined>(undefined);
  useLayoutEffect(() => {
    activeTermRef.current = activeTerm;
    return () => { activeTermRef.current = undefined; };
  }, [activeTerm]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [searchState, setSearchState] = useState<SearchState | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; selection: string | null } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const dragDepth = useRef(0);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => () => uploadAbortRef.current?.abort(), [vm]);

  const copyText = async (text: string) => {
    const copied = await copyTextToClipboard(text);
    onToast(t(copied ? "terminal.clipboardCopied" : "terminal.clipboardCopyFailed"), copied ? "success" : "error");
  };

  const handleCopy = (selection = activeTerm?.getSelectionText()) => {
    if (selection) void copyText(selection);
    else onToast(t("terminal.clipboardSelectFirst"), "info");
  };

  const sendPaste = async (text: string) => {
    try {
      if (!text) return;
      if (activeTab === "console") controller.writeConsole(text);
      else await controller.writeShell(activeTab, text);
    } catch (error) {
      onToast(t("terminal.clipboardPasteFailed", { detail: errorMessage(error) }), "error");
    }
  };

  const handlePaste = async () => {
    if (!activeTerm) return;
    const text = await readTextFromClipboard();
    if (activeTermRef.current !== activeTerm) return;
    if (text === null) {
      setSearchOpen(false);
      setPasteText("");
      setPasteOpen(true);
    } else {
      void sendPaste(text);
      activeTerm.focus();
    }
  };

  const closePaste = useCallback(() => {
    setPasteOpen(false);
    setPasteText("");
    activeTerm?.focus();
  }, [activeTerm]);

  const openSearch = useCallback(() => {
    setContextMenu(null);
    setPasteOpen(false);
    setSearchOpen(true);
    searchInput.current?.focus();
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    activeTerm?.focus();
  }, [activeTerm]);

  useEffect(() => {
    setPasteOpen(false);
    setContextMenu(null);
  }, [activeTab]);

  useEffect(() => {
    setSearchState(null);
    if (!searchOpen || !activeTerm) return;
    activeTerm.onSearchChange = setSearchState;
    return () => {
      activeTerm.onSearchChange = null;
      activeTerm.clearSearch();
    };
  }, [activeTerm, searchOpen]);

  useEffect(() => {
    if (searchOpen) activeTerm?.search(query, { caseSensitive });
  }, [activeTerm, searchOpen, query, caseSensitive]);

  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (document.querySelector(".modal-backdrop")) return;
      if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey &&
          event.key.toLowerCase() === "f") {
        event.preventDefault();
        event.stopPropagation();
        openSearch();
      } else if (event.key === "Escape" && (contextMenu || pasteOpen || searchOpen)) {
        event.preventDefault();
        event.stopPropagation();
        if (contextMenu) setContextMenu(null);
        else if (pasteOpen) closePaste();
        else closeSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [closePaste, closeSearch, contextMenu, openSearch, pasteOpen, searchOpen, shortcutsEnabled]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setContextMenu(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [contextMenu]);

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (event.shiftKey || !(target instanceof Element) || !target.closest(".terminal-stack")) return;
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    setContextMenu({
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      selection: activeTerm?.getSelectionText() ?? null,
    });
  };

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const view = menu?.parentElement;
    if (!contextMenu || !menu || !view) return;
    menu.style.left = `${Math.max(0, Math.min(contextMenu.x, view.clientWidth - menu.offsetWidth))}px`;
    menu.style.top = `${Math.max(0, Math.min(contextMenu.y, view.clientHeight - menu.offsetHeight))}px`;
  }, [contextMenu]);

  const handleDragEnter = (event: DragEvent<HTMLElement>): void => {
    if (!hasFileDrag(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>): void => {
    if (!hasFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>): void => {
    if (!hasFileDrag(event)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLElement>): void => {
    if (!hasFileDrag(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);

    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    if (!vm) {
      onToastRef.current(t("terminal.uploadNeedsVm"), "error");
      return;
    }
    if (uploadAbortRef.current) {
      onToastRef.current(t("terminal.uploadInProgress"), "info");
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    void (async () => {
      try {
        for (let index = 0; index < files.length; index += 1) {
          const file = files[index]!;
          const progress = {
            name: file.name,
            sent: 0,
            total: file.size,
            index: index + 1,
            count: files.length,
          };
          setUpload({ ...progress });
          let lastPaint = 0;
          try {
            const path = await uploadFile(vm, file, {
              signal: controller.signal,
              onBytes: (sent) => {
                const now = performance.now();
                if (!controller.signal.aborted && (sent >= file.size || now - lastPaint > 80)) {
                  lastPaint = now;
                  setUpload({ ...progress, sent });
                }
              },
            });
            onToastRef.current(
              t("terminal.uploaded", { name: file.name, path }),
              "success",
            );
          } catch (err) {
            if (err instanceof Error && err.name === "AbortError") {
              onToastRef.current(t("files.uploadCancelled"), "info");
              break;
            }
            onToastRef.current(
              t("terminal.uploadFailed", { detail: errorMessage(err) }),
              "error",
            );
          }
        }
      } finally {
        uploadAbortRef.current = null;
        setUpload(null);
      }
    })();
  };

  const percent = upload
    ? upload.total > 0
      ? Math.min(100, Math.round((upload.sent / upload.total) * 100))
      : 100
    : 0;

  return (
    <>
      <TerminalTabs
        {...tabProps}
        actions={
          <div className="terminal-actions" role="group" aria-label={t("terminal.actions")}>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              title={t("terminal.copy")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => handleCopy()}
            >
              <CopyIcon size={14} />
              <span className="terminal-action-label">{t("terminal.copy")}</span>
            </button>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              title={t("terminal.paste")}
              disabled={!activeTerm}
              onClick={() => void handlePaste()}
            >
              <ClipboardIcon size={14} />
              <span className="terminal-action-label">{t("terminal.paste")}</span>
            </button>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              aria-expanded={searchOpen}
              aria-keyshortcuts="Control+Shift+F"
              title={t("terminal.findShortcut")}
              onClick={searchOpen ? closeSearch : openSearch}
            >
              <SearchIcon size={14} />
              <span className="terminal-action-label">{t("terminal.find")}</span>
            </button>
          </div>
        }
      />
      <div
        className="terminal-view"
        onContextMenu={handleContextMenu}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="terminal-stack">
          {tabs.map((tab) => (
            <TerminalPane
              key={tab.id}
              controller={controller}
              tab={tab}
              active={tab.id === activeTab}
              fontSize={fontSize}
              terminalRenderer={terminalRenderer}
              registerTerminal={registerTerminal}
              onClipboardWrite={(text) => void copyText(text)}
              onActiveSize={onActiveSize}
              onError={(message) => onToastRef.current(message, "error")}
            />
          ))}
        </div>

        {searchOpen ? (
          <div className="terminal-overlay terminal-search" role="search" aria-label={t("terminal.find")}>
            <input
              ref={searchInput}
              className="input"
              autoFocus
              type="search"
              aria-label={t("terminal.findQuery")}
              placeholder={t("terminal.findQuery")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (event.shiftKey) activeTerm?.findPrevious();
                else activeTerm?.findNext();
              }}
            />
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              aria-label={t("terminal.searchCase")}
              aria-pressed={caseSensitive}
              title={t("terminal.searchCase")}
              onClick={() => setCaseSensitive(!caseSensitive)}
            >
              Aa
            </button>
            <output className="terminal-search-count" aria-busy={searchState?.searching ?? false}>
              {searchState?.limited
                ? "10000+"
                : `${(searchState?.activeIndex ?? -1) + 1} / ${searchState?.count ?? 0}`}
            </output>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              aria-label={t("terminal.searchPrevious")}
              title={t("terminal.searchPrevious")}
              disabled={!searchState?.count}
              onClick={() => activeTerm?.findPrevious()}
            >
              <ArrowUpIcon size={13} />
            </button>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              aria-label={t("terminal.searchNext")}
              title={t("terminal.searchNext")}
              disabled={!searchState?.count}
              onClick={() => activeTerm?.findNext()}
            >
              <ArrowDownIcon size={13} />
            </button>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              aria-label={t("common.close")}
              title={t("common.close")}
              onClick={closeSearch}
            >
              <CloseIcon size={13} />
            </button>
          </div>
        ) : null}

        {pasteOpen ? (
          <form
            className="terminal-overlay terminal-paste"
            onSubmit={(event) => {
              event.preventDefault();
              if (!pasteText) return;
              void sendPaste(pasteText);
              closePaste();
            }}
          >
            <label htmlFor="terminal-paste-text">{t("terminal.clipboardPasteHint")}</label>
            <textarea
              id="terminal-paste-text"
              className="input input-mono"
              rows={3}
              autoFocus
              spellCheck={false}
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
            />
            <div className="terminal-paste-actions">
              <button type="button" className="btn btn-quiet terminal-action" onClick={closePaste}>
                {t("common.cancel")}
              </button>
              <button type="submit" className="btn btn-primary terminal-action" disabled={!pasteText}>
                {t("terminal.paste")}
              </button>
            </div>
          </form>
        ) : null}

        {contextMenu ? (
          <div
            className="terminal-overlay terminal-context"
            ref={menuRef}
            role="group"
            aria-label={t("terminal.actions")}
          >
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              disabled={!contextMenu.selection}
              onClick={() => {
                setContextMenu(null);
                handleCopy(contextMenu.selection);
                activeTerm?.focus();
              }}
            >
              <CopyIcon size={13} />
              <span>{t("terminal.copy")}</span>
            </button>
            <button
              type="button"
              className="btn btn-quiet terminal-action"
              disabled={!activeTerm}
              onClick={() => {
                setContextMenu(null);
                void handlePaste();
              }}
            >
              <ClipboardIcon size={13} />
              <span>{t("terminal.paste")}</span>
            </button>
            <button type="button" className="btn btn-quiet terminal-action" onClick={openSearch}>
              <SearchIcon size={13} />
              <span>{t("terminal.find")}</span>
            </button>
          </div>
        ) : null}

        {dragging ? (
          <div className="drop-overlay" aria-hidden="true">
            <div className="drop-overlay-title">{t("terminal.dropTitle")}</div>
            <div className="drop-overlay-hint">{t("terminal.dropHint")}</div>
          </div>
        ) : null}

        {upload ? (
          <div className="upload-panel" role="status" aria-live="polite">
            <div className="upload-panel-head">
              <span className="upload-panel-name" title={upload.name}>
                {upload.name}
              </span>
              <span className="upload-panel-count">
                {upload.count > 1
                  ? `${upload.index}/${upload.count}`
                  : t("terminal.uploading")}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => uploadAbortRef.current?.abort()}
              >
                {t("common.cancel")}
              </button>
            </div>
            <div
              className="upload-panel-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-label={t("terminal.uploadAria")}
            >
              <div className="upload-panel-fill" style={{ width: `${percent}%` }} />
            </div>
            <div className="upload-panel-meta">
              {formatBytes(upload.sent)} / {formatBytes(upload.total)} · {percent}%
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
