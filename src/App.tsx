// App owns the workbench layout and user actions. The kernel controller is a
// useSyncExternalStore source; preferences live in localStorage. On mount only
// local feature preflight runs (zero kernel/distro network requests until Boot).
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import ActivityBar, { type SidePanelKind } from "./components/ActivityBar";
import BootSplash from "./components/BootSplash";
import DisplaySlot from "./components/DisplaySlot";
import FileBrowserPanel from "./components/FileBrowserPanel";
import { AlertTriangleIcon, CloseIcon, InfoIcon } from "./components/Icons";
import PortPreviewPanel from "./components/PortPreviewPanel";
import SettingsDialog, { type SettingsTab } from "./components/SettingsDialog";
import SidePanel from "./components/SidePanel";
import StatusBar from "./components/StatusBar";
import StoragePanel from "./components/StoragePanel";
import type { TerminalTabInfo } from "./components/TerminalTabs";
import TerminalView, { type ToastTone } from "./components/TerminalView";
import TopBar from "./components/TopBar";
import { I18nProvider, createI18nValue, useI18n } from "./i18n/I18nContext";
import { resolveCurrentLanguage } from "./i18n/language";
import { applyDocumentLanguage, setActiveLanguage, type TFunction } from "./i18n/translate";
import { NoopDisplayAdapter } from "./runtime/displayAdapter";
import { listDistros, resolveDistro } from "./runtime/distros";
import { kernelController, MAX_SHELLS, type KernelSnapshotState } from "./runtime/kernelController";
import { validateWispUrl } from "./runtime/network";
import { loadPreferences, savePreferences, type Preferences } from "./runtime/preferences";
import { runPreflight, type PreflightDiagnostics } from "./runtime/preflight";

const SIDE_PANEL_WIDTH_KEY = "ext-unkernel:v1:sidePanelWidth";
const DEFAULT_SIDE_PANEL_WIDTH = 340;
const MIN_SIDE_PANEL_WIDTH = 260;
const MAX_SIDE_PANEL_WIDTH = 560;

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

interface BannerProps {
  tone: "info" | "warn" | "error";
  children: ReactNode;
  onDismiss?: () => void;
}

function NoticeBanner({ tone, children, onDismiss }: BannerProps) {
  const { t } = useI18n();
  return (
    <div className={`banner banner-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="banner-icon" aria-hidden="true">
        {tone === "info" ? <InfoIcon size={14} /> : <AlertTriangleIcon size={14} />}
      </span>
      <span className="banner-text">{children}</span>
      {onDismiss ? (
        <button
          type="button"
          className="banner-dismiss"
          aria-label={t("common.dismissNotice")}
          onClick={onDismiss}
        >
          <CloseIcon size={12} />
        </button>
      ) : null}
    </div>
  );
}

function loadSidePanelWidth(): number {
  try {
    const raw = localStorage.getItem(SIDE_PANEL_WIDTH_KEY);
    if (!raw) return DEFAULT_SIDE_PANEL_WIDTH;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_SIDE_PANEL_WIDTH;
    return Math.max(MIN_SIDE_PANEL_WIDTH, Math.min(MAX_SIDE_PANEL_WIDTH, parsed));
  } catch {
    return DEFAULT_SIDE_PANEL_WIDTH;
  }
}

function saveSidePanelWidth(width: number): void {
  try {
    localStorage.setItem(SIDE_PANEL_WIDTH_KEY, String(width));
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wispHost(raw: string): string {
  const wisp = validateWispUrl(raw);
  return wisp.ok && wisp.url && !wisp.url.startsWith("/") ? new URL(wisp.url).host : "";
}

function networkLabel(wispUrl: string, count: number, t: TFunction): string {
  const host = wispHost(wispUrl);
  if (host && count > 0) return t("app.wispRoutesValue", { host, count });
  if (host) return t("app.wispValue", { host });
  if (count > 0) return t("app.routesValue", { count });
  return t("app.statusbarOffline");
}

function memoryStatus(
  snapshot: KernelSnapshotState,
  preferences: Preferences,
  t: TFunction,
): string {
  if (snapshot.memoryMiB !== null) {
    return t(
      snapshot.status === "running" ? "app.memoryAllocated" : "app.memoryRequested",
      { mib: snapshot.memoryMiB },
    );
  }
  if (preferences.memoryMiB !== null) {
    return t("app.memoryRequested", { mib: preferences.memoryMiB });
  }
  return t("common.auto");
}

function diskStatus(
  snapshot: KernelSnapshotState,
  preferences: Preferences,
  t: TFunction,
): { label: string; tone: "good" | "warn" | "neutral" } {
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  if (dataDisk) {
    if (dataDisk.mode === "snapshot") {
      return { label: t("app.diskSnapshot"), tone: "warn" };
    }
    if (dataDisk.mode === "persistent") {
      return { label: t("app.diskPersistent"), tone: "good" };
    }
    return { label: t("app.diskAttached"), tone: "neutral" };
  }
  if (preferences.persistData) return { label: t("app.diskPersistent"), tone: "good" };
  return { label: t("app.diskDisabled"), tone: "neutral" };
}

export default function App() {
  const [preferences, setPreferences] = useState<Preferences>(() => loadPreferences());
  const [activePanel, setActivePanel] = useState<SidePanelKind | null>(null);
  const [sidePanelWidth, setSidePanelWidth] = useState<number>(() => loadSidePanelWidth());
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [mountPreflight, setMountPreflight] = useState<PreflightDiagnostics | null>(null);
  const [appWidth, setAppWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024,
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);

  const appRef = useRef<HTMLDivElement | null>(null);

  // App owns the language preference. "auto" resolves against navigator on
  // every render, so switching back to auto re-detects at once.
  const language = resolveCurrentLanguage(preferences.language);
  const i18n = useMemo(() => createI18nValue(language), [language]);
  const { t } = i18n;
  useLayoutEffect(() => {
    setActiveLanguage(language);
    applyDocumentLanguage(language);
  }, [language]);

  // Run lightweight local browser feature detection on mount (zero network requests).
  useEffect(() => {
    let cancelled = false;
    void runPreflight()
      .then((report) => {
        if (!cancelled) setMountPreflight(report);
      })
      .catch(() => {
        // Boot or Settings Diagnostics will surface any check failures.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Track container width for responsive topbar (<520px) and drawer (<760px).
  useEffect(() => {
    const el = appRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    setAppWidth(el.clientWidth || window.innerWidth);
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && Number.isFinite(width)) setAppWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const terminalSize = useRef({ cols: 80, rows: 24 });
  const toastSeq = useRef(0);

  const subscribe = useCallback(
    (onStoreChange: () => void) => kernelController.subscribe(onStoreChange),
    [],
  );
  const getSnapshot = useCallback(() => kernelController.getSnapshot(), []);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const status = snapshot.status;
  const running = status === "running";

  const showToast = useCallback((message: string, tone: ToastTone = "info") => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const isNarrowOverlay = appWidth < 760;
  const isCompactTopbar = appWidth < 520;
  const maxSidePanelWidth = Math.min(
    MAX_SIDE_PANEL_WIDTH,
    Math.max(MIN_SIDE_PANEL_WIDTH, Math.floor(appWidth - 48 - 320)),
  );

  useEffect(() => {
    if (settingsTab === null && !(isNarrowOverlay && activePanel !== null)) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (settingsTab !== null) {
        setSettingsTab(null);
      } else if (isNarrowOverlay && activePanel !== null && !document.querySelector(".modal-backdrop")) {
        setActivePanel(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsTab, isNarrowOverlay, activePanel]);

  // Only a standalone tab gets the browser's leave confirmation; inside the
  // GoDesk iframe the host closes the frame without asking (spec 3.3).
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let topLevel = false;
    try {
      topLevel = window.self === window.top;
    } catch {
      topLevel = false;
    }
    if (!topLevel || (status !== "running" && status !== "booting")) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [status]);

  useEffect(() => {
    setDismissedNotice((current) =>
      current !== null && current === snapshot.notice ? current : null,
    );
  }, [snapshot.notice]);

  const updatePreferences = useCallback((patch: Partial<Preferences>) => {
    setPreferences((current) => savePreferences({ ...current, ...patch }));
  }, []);

  const distros = useMemo(
    () => listDistros(preferences.customDistros),
    [preferences.customDistros],
  );
  const distro = useMemo(
    () => resolveDistro(preferences.selectedDistroId, preferences.customDistros),
    [preferences.selectedDistroId, preferences.customDistros],
  );

  const handleBoot = useCallback(() => {
    void kernelController.boot(preferencesRef.current, NoopDisplayAdapter).catch((error: unknown) => {
      showToast(t("app.toastBootFailed", { detail: errorMessage(error) }), "error");
    });
  }, [showToast, t]);

  const handleCancelBoot = useCallback(() => {
    kernelController.cancelBoot();
  }, []);

  const handlePoweroff = useCallback(() => {
    void kernelController.poweroff().then((clean) => {
      if (!clean && !kernelController.getSnapshot().notice) {
        showToast(t("app.toastPoweroffStuck"), "error");
      }
    });
  }, [showToast, t]);

  const handleForceStop = useCallback(() => {
    const currentNotice = kernelController.getSnapshot().notice;
    if (currentNotice) setDismissedNotice(currentNotice);
    void kernelController.forceStop();
  }, []);

  const handleSync = useCallback(async () => {
    if (kernelController.status !== "running" || syncing) return;
    setSyncing(true);
    try {
      const ok = await kernelController.sync();
      showToast(
        ok ? t("app.toastSyncOk") : t("app.toastSyncNoConfirm"),
        ok ? "success" : "error",
      );
    } catch (error) {
      showToast(t("app.toastSyncFailed", { detail: errorMessage(error) }), "error");
    } finally {
      setSyncing(false);
    }
  }, [showToast, syncing, t]);

  const handleRestart = useCallback(async () => {
    const before = kernelController.status;
    try {
      if (before === "running") {
        const clean = await kernelController.poweroff();
        if (!clean) await kernelController.forceStop();
      } else if (before === "stopping") {
        await kernelController.forceStop();
      }
      const after = kernelController.status;
      if (after === "stopped" || after === "error") {
        await kernelController.boot(preferencesRef.current, NoopDisplayAdapter);
      }
    } catch (error) {
      showToast(t("app.toastRestartFailed", { detail: errorMessage(error) }), "error");
    }
  }, [showToast, t]);

  const handleNewShell = useCallback(() => {
    void (async () => {
      const { cols, rows } = terminalSize.current;
      try {
        await kernelController.openShell(cols, rows);
      } catch (error) {
        showToast(errorMessage(error), "error");
      }
    })();
  }, [showToast]);

  const handleCloseShell = useCallback((id: string) => {
    void kernelController.closeShell(id);
  }, []);

  const handleSelectTab = useCallback((id: string) => {
    kernelController.selectTab(id);
  }, []);

  const handleActiveSize = useCallback((cols: number, rows: number) => {
    terminalSize.current = { cols, rows };
  }, []);

  const togglePanel = useCallback((panel: SidePanelKind) => {
    setActivePanel((current) => (current === panel ? null : panel));
  }, []);

  const handleResizePanel = useCallback((nextWidth: number) => {
    const clamped = Math.max(MIN_SIDE_PANEL_WIDTH, Math.min(MAX_SIDE_PANEL_WIDTH, nextWidth));
    setSidePanelWidth(clamped);
    saveSidePanelWidth(clamped);
  }, []);

  const openSettings = useCallback((tab: SettingsTab = "general") => {
    setSettingsTab(tab);
  }, []);

  const toggleLanguage = useCallback(() => {
    updatePreferences({ language: language === "zh-CN" ? "en" : "zh-CN" });
  }, [language, updatePreferences]);

  const tabs = useMemo<TerminalTabInfo[]>(() => {
    const list: TerminalTabInfo[] = [
      { id: "console", kind: "console", label: t("terminal.console") },
    ];
    for (const shell of snapshot.shells) {
      list.push({
        id: shell.id,
        kind: "shell",
        label: t("terminal.shellTitle", { number: shell.number }),
        status: shell.status,
      });
    }
    return list;
  }, [snapshot.shells, t]);

  const activeTabId = tabs.some((tab) => tab.id === snapshot.activeTab)
    ? snapshot.activeTab
    : "console";

  useEffect(() => {
    if (!running || settingsTab !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector(".modal-backdrop")) return;
      const key = event.key.toLowerCase();
      if (
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        (key === "t" || key === "w")
      ) {
        event.stopPropagation();
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      if (key !== "t" && key !== "w" && !/^[1-9]$/.test(key)) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (key === "t") {
        handleNewShell();
      } else if (key === "w") {
        if (activeTabId !== "console") handleCloseShell(activeTabId);
      } else {
        const tab = tabs[Number(key) - 1];
        if (tab) handleSelectTab(tab.id);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    running,
    settingsTab,
    tabs,
    activeTabId,
    handleNewShell,
    handleCloseShell,
    handleSelectTab,
  ]);

  const vm = running ? kernelController.kernel : null;
  const browseDefaultDir = (snapshot.distro?.id ?? distro.id) === "none" ? "/root" : "/home/user";

  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  const snapshotMode = dataDisk?.mode === "snapshot";
  const notice = snapshot.notice && snapshot.notice !== dismissedNotice ? snapshot.notice : null;

  const disk = diskStatus(snapshot, preferences, t);
  const network = running || status === "booting" || status === "stopping" ? snapshot.network : null;
  const networkStatus = networkLabel(
    network?.wispUrl ?? preferences.wispUrl,
    network?.routeCount ?? preferences.fetchRoutes.length,
    t,
  );
  const netStats = running ? snapshot.netStats : null;
  const showCloseWarning =
    status === "running" || status === "booting" || status === "stopping";
  const statusHintTitle =
    status === "unsupported"
      ? t("app.statusHintUnsupported")
      : status === "error"
        ? t("app.statusHintError")
        : !showCloseWarning && status === "preflight"
          ? t("app.statusHintPreflight")
          : showCloseWarning
            ? t("app.statusHintClosing")
            : t("app.statusHintIdle");
  const statusHintShort = showCloseWarning
    ? t("statusbar.closingShort")
    : status === "unsupported"
      ? t("status.unsupported")
      : status === "error"
        ? t("status.error")
        : t("statusbar.readyShort");

  const sidePanelTitle =
    activePanel === "files"
      ? t("sidepanel.filesTitle")
      : activePanel === "ports"
        ? t("sidepanel.portsTitle")
        : activePanel === "storage"
          ? t("sidepanel.storageTitle")
          : "";

  const effectivePanelWidth = Math.max(
    MIN_SIDE_PANEL_WIDTH,
    Math.min(maxSidePanelWidth, sidePanelWidth),
  );

  return (
    <I18nProvider value={i18n}>
      <div className="app" ref={appRef} data-status={status}>
        <TopBar
          snapshot={snapshot}
          distro={distro}
          syncing={syncing}
          compact={isCompactTopbar}
          onBoot={handleBoot}
          onCancelBoot={handleCancelBoot}
          onRestart={() => void handleRestart()}
          onPoweroff={handlePoweroff}
          onForceStop={handleForceStop}
          onSync={() => void handleSync()}
        />

        <div className="workbench">
          <ActivityBar
            activePanel={activePanel}
            settingsOpen={settingsTab !== null}
            onTogglePanel={togglePanel}
            onOpenSettings={() => openSettings("general")}
          />

          <div className="workbench-body">
            {activePanel ? (
              <SidePanel
                title={sidePanelTitle}
                width={effectivePanelWidth}
                overlay={isNarrowOverlay}
                minWidth={MIN_SIDE_PANEL_WIDTH}
                maxWidth={maxSidePanelWidth}
                onResize={handleResizePanel}
                onClose={() => setActivePanel(null)}
              >
                {activePanel === "files" ? (
                  <FileBrowserPanel
                    vm={vm}
                    defaultDir={browseDefaultDir}
                    panelWidth={effectivePanelWidth}
                    onBoot={handleBoot}
                  />
                ) : null}
                {activePanel === "ports" ? (
                  <PortPreviewPanel vm={vm} onBoot={handleBoot} />
                ) : null}
                {activePanel === "storage" ? (
                  <StoragePanel snapshot={snapshot} preferences={preferences} />
                ) : null}
              </SidePanel>
            ) : null}

            <div className="workspace-column">
              {snapshotMode && (running || status === "booting" || status === "stopping") ? (
                <NoticeBanner tone="warn">
                  <strong>{t("app.snapshotModeTitle")}</strong> {t("app.snapshotModeBody")}
                </NoticeBanner>
              ) : null}

              {!preferences.persistData && (running || status === "booting") ? (
                <NoticeBanner tone="info">{t("app.temporaryModeBody")}</NoticeBanner>
              ) : null}

              {notice ? (
                <NoticeBanner
                  tone={snapshot.noticeTone}
                  onDismiss={() => setDismissedNotice(notice)}
                >
                  {notice}
                </NoticeBanner>
              ) : null}

              <main className="workspace">
                {running ? (
                  <>
                    <TerminalView
                      controller={kernelController}
                      tabs={tabs}
                      activeTab={activeTabId}
                      canOpenShell={snapshot.shells.length < MAX_SHELLS}
                      onSelect={handleSelectTab}
                      onClose={handleCloseShell}
                      onNewShell={handleNewShell}
                      fontSize={preferences.terminalFontSize}
                      terminalRenderer={preferences.terminalRenderer}
                      shortcutsEnabled={settingsTab === null}
                      vm={vm}
                      onActiveSize={handleActiveSize}
                      onToast={showToast}
                    />
                    <DisplaySlot adapter={NoopDisplayAdapter} vm={vm} />
                  </>
                ) : (
                  <BootSplash
                    snapshot={snapshot}
                    preferences={preferences}
                    distros={distros}
                    distro={distro}
                    networkLabel={networkStatus}
                    mountPreflight={snapshot.preflight ?? mountPreflight}
                    onSelectDistro={(id) => updatePreferences({ selectedDistroId: id })}
                    onBoot={handleBoot}
                    onCancelBoot={handleCancelBoot}
                    onForceStop={handleForceStop}
                    onOpenSettings={openSettings}
                    onOpenStorage={() => setActivePanel("storage")}
                  />
                )}
              </main>
            </div>
          </div>
        </div>

        <StatusBar
          memoryText={memoryStatus(snapshot, preferences, t)}
          networkText={networkStatus}
          netStats={netStats}
          diskText={disk.label}
          diskTone={disk.tone}
          statusHint={statusHintShort}
          statusHintTitle={statusHintTitle}
          showCloseWarning={showCloseWarning}
          language={language}
          onOpenSettings={openSettings}
          onToggleStorage={() => togglePanel("storage")}
          onToggleLanguage={toggleLanguage}
        />

        {toast ? (
          <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
            <span className="toast-text">{toast.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label={t("common.dismissMessage")}
              onClick={() => setToast(null)}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ) : null}

        {settingsTab !== null ? (
          <SettingsDialog
            preferences={preferences}
            onChange={updatePreferences}
            initialPreflight={snapshot.preflight ?? mountPreflight}
            status={status}
            activeTab={settingsTab}
            onSelectTab={setSettingsTab}
            onClose={() => setSettingsTab(null)}
          />
        ) : null}
      </div>
    </I18nProvider>
  );
}
