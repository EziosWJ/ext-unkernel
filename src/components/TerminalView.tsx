// The running workspace: one @wterm/dom terminal per tab (console plus PTY
// shells), all kept mounted so each tab keeps its own scrollback, with only the
// active one painted. A ResizeObserver fits the grid and forwards cols/rows to
// vm.resize() / pty.resize() through the controller. Dropping files on the
// workspace streams them into the guest's ~/Downloads (spec 5.3).
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";
import type { WTerm } from "@wterm/dom";
import type { WorkerKernel } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import type { KernelController } from "../runtime/kernelController";
import { uploadFile } from "../runtime/files";
import type { TerminalTabInfo } from "./TerminalTabs";

export type ToastTone = "info" | "success" | "error";

export interface TerminalViewProps {
  controller: KernelController;
  tabs: readonly TerminalTabInfo[];
  activeTab: string;
  /** Terminal font size from preferences.terminalFontSize. */
  fontSize: number;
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
  onActiveSize?: (cols: number, rows: number) => void;
  onError?: (message: string) => void;
}

function TerminalPane({ controller, tab, active, fontSize, onActiveSize, onError }: TerminalPaneProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<WTerm | null>(null);
  const [error, setError] = useState<string | null>(null);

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
          renderingPaused: !activeRef.current,
          scrollbackLines: 2000,
          onData: sendInput,
          onResize: applySize,
        });
        termRef.current = current;
        await current.init();
        if (disposed) return; // cleanup already destroyed this instance (or will never see it)

        // History + live stream in one synchronous block: no byte is lost or
        // replayed between the two calls.
        const term = current;
        if (isShell) {
          term.write(controller.getShellHistory(tabId));
          unsubscribe = controller.subscribeShell(tabId, (bytes) => term.write(bytes));
        } else {
          term.write(controller.getConsoleHistory());
          unsubscribe = controller.subscribeConsole((bytes) => term.write(bytes));
        }
        term.setRenderingPaused(!activeRef.current);

        observer = new ResizeObserver(() => scheduleFit());
        observer.observe(host);
        scheduleFit();

        if (activeRef.current) {
          requestAnimationFrame(() => {
            if (!disposed && current) current.focus();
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
      const instance = current ?? termRef.current;
      termRef.current = null;
      instance?.destroy();
    };
  }, [controller, isShell, tabId]);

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
  tabs,
  activeTab,
  fontSize,
  vm,
  onActiveSize,
  onToast,
}: TerminalViewProps) {
  const { t } = useI18n();
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const dragDepth = useRef(0);
  const uploading = useRef(false);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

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
    if (uploading.current) {
      onToastRef.current(t("terminal.uploadInProgress"), "info");
      return;
    }

    uploading.current = true;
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
              onBytes: (sent) => {
                const now = performance.now();
                if (sent >= file.size || now - lastPaint > 80) {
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
            onToastRef.current(
              t("terminal.uploadFailed", { detail: errorMessage(err) }),
              "error",
            );
          }
        }
      } finally {
        uploading.current = false;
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
    <div
      className="terminal-view"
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
            onActiveSize={onActiveSize}
            onError={(message) => onToastRef.current(message, "error")}
          />
        ))}
      </div>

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
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
