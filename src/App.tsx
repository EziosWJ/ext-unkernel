// App owns the shell layout and every user action. The kernel controller is a
// useSyncExternalStore source; preferences live in localStorage. Nothing here
// boots on mount: opening the page stays in "idle" with zero kernel/distro
// requests until the user presses Boot.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import BootSplash from "./components/BootSplash";
import DisplaySlot from "./components/DisplaySlot";
import FileBrowserDialog from "./components/FileBrowserDialog";
import SettingsDialog from "./components/SettingsDialog";
import StorageDialog from "./components/StorageDialog";
import TerminalTabs, { type TerminalTabInfo } from "./components/TerminalTabs";
import TerminalView, { type ToastTone } from "./components/TerminalView";
import TopBar, { type DialogKind } from "./components/TopBar";
import { NoopDisplayAdapter } from "./runtime/displayAdapter";
import { listDistros, resolveDistro } from "./runtime/distros";
import { kernelController, MAX_SHELLS, type KernelSnapshotState } from "./runtime/kernelController";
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
  return (
    <div className={`banner banner-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="banner-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="banner-text">{children}</span>
      {onDismiss ? (
        <button type="button" className="banner-dismiss" aria-label="Dismiss notice" onClick={onDismiss}>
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
  const value = raw.trim();
  if (!value) return "";
  if (/^wss?:\/\//i.test(value)) {
    try {
      return new URL(value).host || value;
    } catch {
      return value;
    }
  }
  return value;
}

function memoryStatus(snapshot: KernelSnapshotState, preferences: Preferences): string {
  if (snapshot.memoryMiB !== null) {
    return `${snapshot.memoryMiB} MiB ${snapshot.status === "running" ? "allocated" : "requested"}`;
  }
  if (preferences.memoryMiB !== null) return `${preferences.memoryMiB} MiB requested`;
  return "Auto";
}

function diskStatus(
  snapshot: KernelSnapshotState,
  preferences: Preferences,
): { label: string; tone: string } {
  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  if (dataDisk) {
    if (dataDisk.mode === "snapshot") return { label: "Snapshot (memory only)", tone: "is-warn" };
    if (dataDisk.mode === "persistent") return { label: "Persistent", tone: "is-good" };
    return { label: "Attached", tone: "" };
  }
  if (preferences.persistData) return { label: "Persistent", tone: "is-good" };
  return { label: "Disabled", tone: "" };
}

export default function App() {
  const [preferences, setPreferences] = useState<Preferences>(() => loadPreferences());
  const [openDialog, setOpenDialog] = useState<DialogKind | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);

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
      showToast(`Boot failed: ${errorMessage(error)}`, "error");
    });
  }, [showToast]);

  const handleCancelBoot = useCallback(() => {
    kernelController.cancelBoot();
  }, []);

  const handlePoweroff = useCallback(() => {
    void kernelController.poweroff().then((clean) => {
      if (!clean && !kernelController.getSnapshot().notice) {
        showToast("The guest did not power off; use Force stop if it is stuck.", "error");
      }
    });
  }, [showToast]);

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
        ok ? "Guest file systems flushed to persistent storage." : "The guest did not confirm a flush.",
        ok ? "success" : "error",
      );
    } catch (error) {
      showToast(`Sync failed: ${errorMessage(error)}`, "error");
    } finally {
      setSyncing(false);
    }
  }, [showToast, syncing]);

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
      showToast(`Restart failed: ${errorMessage(error)}`, "error");
    }
  }, [showToast]);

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
    const list: TerminalTabInfo[] = [{ id: "console", kind: "console", label: "Console" }];
    for (const shell of snapshot.shells) {
      list.push({ id: shell.id, kind: "shell", label: shell.title, status: shell.status });
    }
    return list;
  }, [snapshot.shells]);

  const activeTabId = tabs.some((tab) => tab.id === snapshot.activeTab)
    ? snapshot.activeTab
    : "console";
  const vm = running ? kernelController.kernel : null;
  // BusyBox boots to /root; distro images log in as an unprivileged user whose
  // home is /home/user, so that is where the file browser starts.
  const browseDefaultDir = (snapshot.distro?.id ?? distro.id) === "none" ? "/root" : "/home/user";

  const dataDisk = snapshot.disks.find((disk) => disk.kind === "data");
  const snapshotMode = dataDisk?.mode === "snapshot";
  const notice = snapshot.notice && snapshot.notice !== dismissedNotice ? snapshot.notice : null;

  const disk = diskStatus(snapshot, preferences);
  const network = wispHost(preferences.wispUrl);
  const showCloseWarning =
    status === "running" || status === "booting" || status === "stopping";
  const statusHint =
    status === "unsupported"
      ? "Unsupported browser — no VM can start here."
      : status === "error"
        ? "Boot failed — see the error card above."
        : !showCloseWarning && status === "preflight"
          ? "Preflight only — nothing is running yet."
          : showCloseWarning
            ? "Closing this window terminates the running browser VM; Sync or Poweroff first."
            : "Idle — nothing is running.";

  return (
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
          <strong>Snapshot mode.</strong> Writes to <code>/data</code> stay in memory and are
          lost when this instance stops. Close the other tab that holds the disk lock, then start
          again to persist.
        </NoticeBanner>
      ) : null}

      {!preferences.persistData && (running || status === "booting") ? (
        <NoticeBanner tone="info" icon="i">
          Temporary mode: no <code>/data</code> disk is attached, so anything written inside the
          guest disappears when it stops.
        </NoticeBanner>
      ) : null}

      {notice ? (
        <NoticeBanner
          tone={notice.includes("could not save") ? "error" : "warn"}
          icon={notice.includes("could not save") ? "✕" : "!"}
          onDismiss={() => setDismissedNotice(notice)}
        >
          {notice}
        </NoticeBanner>
      ) : null}

      <main className="workspace">
        {running ? (
          <>
            <TerminalTabs
              tabs={tabs}
              activeTab={activeTabId}
              canOpenShell={snapshot.shells.length < MAX_SHELLS}
              onSelect={handleSelectTab}
              onClose={handleCloseShell}
              onNewShell={handleNewShell}
            />
            <TerminalView
              controller={kernelController}
              tabs={tabs}
              activeTab={activeTabId}
              fontSize={preferences.terminalFontSize}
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
            distro={distro}
            onBoot={handleBoot}
            onCancelBoot={handleCancelBoot}
            onForceStop={handleForceStop}
            onOpenSettings={() => handleOpenDialog("settings")}
          />
        )}
      </main>

      <footer className="statusbar">
        <span
          className="statusbar-item"
          title="The kernel runs in one Web Worker; messages cross via postMessage."
        >
          <span className="statusbar-key">Mode</span>
          <span className="statusbar-value">Single-core Web Worker</span>
        </span>
        <span className="statusbar-item">
          <span className="statusbar-key">Memory</span>
          <span className="statusbar-value">{memoryStatus(snapshot, preferences)}</span>
        </span>
        <span className="statusbar-item">
          <span className="statusbar-key">Network</span>
          <span className="statusbar-value">{network ? `Wisp · ${network}` : "Offline"}</span>
        </span>
        <span className="statusbar-item">
          <span className="statusbar-key">Disk</span>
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
            aria-label="Dismiss message"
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
  );
}
