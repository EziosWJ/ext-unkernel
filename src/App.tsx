// App owns the shell layout and every user action. The kernel controller is a
// useSyncExternalStore source; preferences live in localStorage. Nothing here
// boots on mount: opening the page stays in "idle" with zero kernel/distro
// requests until the user presses Boot.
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
import BootSplash from "./components/BootSplash";
import DisplaySlot from "./components/DisplaySlot";
import FileBrowserDialog from "./components/FileBrowserDialog";
import PortPreviewDialog from "./components/PortPreviewDialog";
import SettingsDialog from "./components/SettingsDialog";
import StorageDialog from "./components/StorageDialog";
import type { TerminalTabInfo } from "./components/TerminalTabs";
import TerminalView, { type ToastTone } from "./components/TerminalView";
import TopBar, { type DialogKind } from "./components/TopBar";
import { I18nProvider, createI18nValue, useI18n } from "./i18n/I18nContext";
import { resolveCurrentLanguage } from "./i18n/language";
import { applyDocumentLanguage, setActiveLanguage, type TFunction } from "./i18n/translate";
import { NoopDisplayAdapter } from "./runtime/displayAdapter";
import { listDistros, resolveDistro } from "./runtime/distros";
import { kernelController, MAX_SHELLS, type KernelSnapshotState } from "./runtime/kernelController";
import { validateWispUrl } from "./runtime/network";
import { loadPreferences, savePreferences, type Preferences } from "./runtime/preferences";

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

interface BannerProps {
  tone: "info" | "warn" | "error";
  icon: string;
  children: ReactNode;
  onDismiss?: () => void;
}

function NoticeBanner({ tone, icon, children, onDismiss }: BannerProps) {
  const { t } = useI18n();
  return (
    <div className={`banner banner-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="banner-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="banner-text">{children}</span>
      {onDismiss ? (
        <button
          type="button"
          className="banner-dismiss"
          aria-label={t("common.dismissNotice")}
          onClick={onDismiss}
        >
          ×
        </button>
      ) : null}
    </div>
  );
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
): { label: string; tone: string } {
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  if (dataDisk) {
    if (dataDisk.mode === "snapshot") {
      return { label: t("app.diskSnapshot"), tone: "is-warn" };
    }
    if (dataDisk.mode === "persistent") {
      return { label: t("app.diskPersistent"), tone: "is-good" };
    }
    return { label: t("app.diskAttached"), tone: "" };
  }
  if (preferences.persistData) return { label: t("app.diskPersistent"), tone: "is-good" };
  return { label: t("app.diskDisabled"), tone: "" };
}

export default function App() {
  const [preferences, setPreferences] = useState<Preferences>(() => loadPreferences());
  const [openDialog, setOpenDialog] = useState<DialogKind | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);

  // App owns the language preference. "auto" is resolved against the current
  // navigator on every render, so switching back to auto re-detects at once.
  const language = resolveCurrentLanguage(preferences.language);
  const i18n = useMemo(() => createI18nValue(language), [language]);
  const { t } = i18n;
  useLayoutEffect(() => {
    setActiveLanguage(language);
    applyDocumentLanguage(language);
  }, [language]);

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

  useEffect(() => {
    if (!openDialog) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenDialog(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openDialog]);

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
    setDismissedNotice((current) => (current !== null && current === snapshot.notice ? current : null));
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
    // A "poweroff timed out, use Force stop" notice has served its purpose once
    // the user actually forces the stop.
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

  const handleOpenDialog = useCallback((kind: DialogKind) => {
    setOpenDialog(kind);
  }, []);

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
    if (!running || openDialog !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey &&
          (key === "t" || key === "w")) {
        // The terminal input handler would otherwise consume these browser shortcuts.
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
  }, [running, openDialog, tabs, activeTabId, handleNewShell, handleCloseShell, handleSelectTab]);

  const vm = running ? kernelController.kernel : null;
  // BusyBox boots to /root; distro images log in as an unprivileged user whose
  // home is /home/user, so that is where the file browser starts.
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
  const statusHint =
    status === "unsupported"
      ? t("app.statusHintUnsupported")
      : status === "error"
        ? t("app.statusHintError")
        : !showCloseWarning && status === "preflight"
          ? t("app.statusHintPreflight")
          : showCloseWarning
            ? t("app.statusHintClosing")
            : t("app.statusHintIdle");

  return (
    <I18nProvider value={i18n}>
      <div className="app" data-status={status}>
      <TopBar
        snapshot={snapshot}
        distros={distros}
        selectedDistroId={distro.id}
        syncing={syncing}
        onSelectDistro={(id) => updatePreferences({ selectedDistroId: id })}
        onBoot={handleBoot}
        onCancelBoot={handleCancelBoot}
        onRestart={() => void handleRestart()}
        onPoweroff={handlePoweroff}
        onForceStop={handleForceStop}
        onSync={() => void handleSync()}
        onNewShell={handleNewShell}
        onOpenDialog={handleOpenDialog}
      />

      {snapshotMode && (running || status === "booting" || status === "stopping") ? (
        <NoticeBanner tone="warn" icon="!">
          <strong>{t("app.snapshotModeTitle")}</strong> {t("app.snapshotModeBody")}
        </NoticeBanner>
      ) : null}

      {!preferences.persistData && (running || status === "booting") ? (
        <NoticeBanner tone="info" icon="i">
          {t("app.temporaryModeBody")}
        </NoticeBanner>
      ) : null}

      {notice ? (
        <NoticeBanner
          tone={snapshot.noticeTone}
          icon={snapshot.noticeTone === "error" ? "✕" : "!"}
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
              shortcutsEnabled={openDialog === null}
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
            networkLabel={networkStatus}
            distro={distro}
            onBoot={handleBoot}
            onCancelBoot={handleCancelBoot}
            onForceStop={handleForceStop}
            onOpenSettings={() => handleOpenDialog("settings")}
          />
        )}
      </main>

      <footer className="statusbar">
        <span className="statusbar-item" title={t("app.statusbarModeTitle")}>
          <span className="statusbar-key">{t("app.statusbarMode")}</span>
          <span className="statusbar-value">{t("app.statusbarModeValue")}</span>
        </span>
        <span className="statusbar-item">
          <span className="statusbar-key">{t("app.statusbarMemory")}</span>
          <span className="statusbar-value">{memoryStatus(snapshot, preferences, t)}</span>
        </span>
        <span className="statusbar-item">
          <span className="statusbar-key">{t("app.statusbarNetwork")}</span>
          <span className="statusbar-value">{networkStatus}</span>
          {netStats ? (
            <span
              className="statusbar-net-stats"
              title={t("app.networkStatsTitle", {
                tcp: netStats.tcpOpened,
                udp: netStats.udpOpened,
                dns: netStats.dns,
              })}
            >
              ↓{netStats.rx} ↑{netStats.tx}
            </span>
          ) : null}
        </span>
        <span className="statusbar-item">
          <span className="statusbar-key">{t("app.statusbarDisk")}</span>
          <span className={`statusbar-value ${disk.tone}`.trim()}>{disk.label}</span>
        </span>
        <span className={`statusbar-hint${showCloseWarning ? " is-warn" : ""}`}>{statusHint}</span>
      </footer>

      {toast ? (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          <span className="toast-text">{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            aria-label={t("common.dismissMessage")}
            onClick={() => setToast(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      {openDialog === "files" ? (
        <FileBrowserDialog
          vm={vm}
          defaultDir={browseDefaultDir}
          onClose={() => setOpenDialog(null)}
        />
      ) : null}
      {openDialog === "ports" ? (
        <PortPreviewDialog vm={vm} onClose={() => setOpenDialog(null)} />
      ) : null}
      {openDialog === "storage" ? (
        <StorageDialog
          snapshot={snapshot}
          preferences={preferences}
          onClose={() => setOpenDialog(null)}
        />
      ) : null}
      {openDialog === "settings" ? (
        <SettingsDialog
          preferences={preferences}
          onChange={updatePreferences}
          initialPreflight={snapshot.preflight}
          status={status}
          onClose={() => setOpenDialog(null)}
        />
      ) : null}
      </div>
    </I18nProvider>
  );
}
