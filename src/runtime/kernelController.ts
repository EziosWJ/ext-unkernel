// Kernel runtime controller (spec 3.2 / 5.2): the state machine around
// createKernel({ worker: true }), the console ring buffer, PTY shells, and
// the lifecycle/storage actions. UI components only talk to this class.
//
// Nothing here downloads or compiles the WASM kernel at import time: the
// first network request happens inside boot(), which only runs when the user
// presses Start. A missing JSPI ends in "unsupported" before any download.
import {
  BootError,
  autoMemoryMiB,
  createKernel,
  type BootProgress,
  type CreateKernelOptions,
  type DiskSpec,
  type ExitKind,
  type ExitResult,
  type NetSpec,
  type NetStats,
  type Pty,
  type WorkerKernel,
} from "unkernel/web";
import { resolveDistro as sdkResolveDistro, type DistroEntry } from "./distros";
import { buildNetSpec as sdkBuildNetSpec } from "./network";
import { runPreflight as sdkRunPreflight, type PreflightDiagnostics } from "./preflight";
import { acquireDiskLock, downloadKwsparse as sdkDownloadKwsparse, type DiskLock, type KwsparseDownload } from "./storage";
import { NoopDisplayAdapter, type DisplayAdapter } from "./displayAdapter";
import type { CustomDistro, FetchRouteEntry, Preferences } from "./preferences";
import { t } from "../i18n/translate";

export type NetStatsSnapshot = Readonly<NetStats>;

export type KernelStatus =
  | "idle"
  | "preflight"
  | "booting"
  | "running"
  | "stopping"
  | "stopped"
  | "error"
  | "unsupported";

/** How many PTY shells one instance may open (spec 2.1: the console is not one of them). */
export const MAX_SHELLS = 8;

/** poweroff() waits this long for vm.exited before it suggests Force Stop (spec 3.2). */
export const POWEROFF_TIMEOUT_MS = 8000;

/** forceStop() lets one last sync try for this long, then calls vm.stop(). */
export const FORCE_STOP_SYNC_TIMEOUT_MS = 3000;

/** Bytes of console output kept for terminals that mount late (the guest's own ring keeps 1 MiB). */
const CONSOLE_LIMIT_BYTES = 256 * 1024;

/** Bytes of output kept for each PTY shell. */
const SHELL_LIMIT_BYTES = 128 * 1024;

/** Host diagnostic lines kept for the boot screen. */
const MAX_LOG_LINES = 200;

/** The kernel bundle next to the page (built into web/assets/ by fetch-assets.mjs). */
const KERNEL_ASSET_PATH = "./assets/unkernel.wasm.gz";

/** A PTY shell as the tab bar sees it. */
export interface ShellSessionInfo {
  id: string;
  /** Seat number: the console is 1, the first shell 2 (the "Shell 2" tab). */
  number: number;
  title: string;
  status: "opening" | "open" | "closed";
  cols: number;
  rows: number;
  /** The guest program's pid, once it runs. */
  pid: number | null;
  /** The pty number: the program's terminal is /dev/pts/<pts>. */
  pts: number | null;
  /** The program's exit status when it ended with one. */
  exitCode: number | null;
}

/** A disk as the storage panel sees it: the planned spec before boot, the live state after. */
export interface DiskRuntimeState {
  /** Index in createKernel's `disks`, as vm.exportDisk() takes it. */
  index: number;
  /** "data" for the bundled /data disk, else the SDK's kind. */
  kind: string;
  /** Persistence mode of a data disk; null for other disks. */
  mode: "persistent" | "snapshot" | null;
  /** Flushes reached storage that outlives this page. */
  persistent: boolean;
  /** Bytes, once the kernel reports them. */
  sizeBytes: number | null;
  /** Blocks that differ from the disk's template, once the kernel reports them. */
  overlayBlocks: number | null;
}

/** Boot progress flattened for the boot screen (BootProgress is a union of stages). */
export interface BootProgressState {
  stage: BootProgress["stage"];
  /** 0..1 when a download knows its total, else null. */
  fraction: number | null;
  loaded: number | null;
  total: number | null;
  /** One line to show under the progress bar. */
  message: string;
}

/** How the last kernel run ended. */
export interface KernelExitState {
  kind: ExitKind;
  code: number;
  reason: string;
}

/**
 * The immutable state snapshot handed to React (useSyncExternalStore):
 * a new object only when something visible changed.
 */
export interface KernelSnapshotState {
  status: KernelStatus;
  /** One line explaining the status and, when something failed, what to do next. */
  detail: string;
  /** Actionable problems (preflight failures, crash reasons) for the diagnostics list. */
  problems: readonly string[];
  /** Non-fatal banner: memory-snapshot disk mode, a failed disk save, a stuck poweroff. */
  notice: string | null;
  /** Severity of that banner; a failed disk save is an error, the rest are warnings. */
  noticeTone: "warn" | "error";
  /** Preflight diagnostics, once boot() ran runPreflight(). */
  preflight: PreflightDiagnostics | null;
  /** The distro resolved for the current (or last) boot. */
  distro: { id: string; name: string; url: string | null } | null;
  /** Memory requested for the boot; the size actually allocated once running. */
  memoryMiB: number | null;
  /** Network settings accepted for the current boot. */
  network: { wispUrl: string; routeCount: number } | null;
  netStats: NetStatsSnapshot | null;
  /** Attached disks (planned before boot, live while running). */
  disks: readonly DiskRuntimeState[];
  /** Boot progress while booting, else null. */
  progress: BootProgressState | null;
  /** PTY shells in tab order. */
  shells: readonly ShellSessionInfo[];
  /** Active tab: "console" or a shell id. */
  activeTab: string;
  /** How the last run ended, when it ended on its own or was stopped. */
  exit: KernelExitState | null;
  /** Host diagnostic lines of this boot (bounded). */
  log: readonly string[];
}

/** createKernel({ worker: true }) as the controller calls it (narrowed for injectable tests). */
export type KernelFactory = (options: CreateKernelOptions & { worker: true }) => Promise<WorkerKernel>;

/** The side effects boot() and the storage actions need; every one is replaceable in tests. */
export interface KernelControllerDeps {
  createKernel: KernelFactory;
  runPreflight: () => Promise<PreflightDiagnostics>;
  acquireDiskLock: () => Promise<DiskLock>;
  resolveDistro: (id: string, customDistros: readonly CustomDistro[]) => DistroEntry;
  buildNetSpec: (wispUrl: string, fetchRoutes: readonly FetchRouteEntry[]) => NetSpec | undefined;
  downloadKwsparse: (parts: BlobPart[], blocks: number) => Promise<KwsparseDownload>;
  autoMemoryMiB: () => { mib: number; why: string };
  /** The page URL assets resolve against; null outside a browser (tests, Node). */
  locationHref: () => string | null;
}

const DEFAULT_DEPS: KernelControllerDeps = {
  createKernel: (options) => createKernel(options),
  runPreflight: () => sdkRunPreflight(),
  acquireDiskLock: () => acquireDiskLock(),
  resolveDistro: (id, customDistros) => sdkResolveDistro(id, customDistros),
  buildNetSpec: sdkBuildNetSpec,
  downloadKwsparse: (parts, blocks) => sdkDownloadKwsparse(parts, blocks),
  autoMemoryMiB: () => autoMemoryMiB(),
  locationHref: () => (typeof location !== "undefined" && location?.href ? location.href : null),
};

/** A bounded byte buffer: the last `limit` bytes, appended chunk by chunk. */
class ByteRing {
  private chunks: Uint8Array[] = [];
  private bytes = 0;

  constructor(private readonly limit: number) {}

  /** Append a chunk (copied, so the stream may reuse its buffer); returns what was stored. */
  push(data: Uint8Array): Uint8Array {
    let copy = data.slice();
    if (copy.length > this.limit) copy = copy.subarray(copy.length - this.limit).slice();
    this.chunks.push(copy);
    this.bytes += copy.length;
    while (this.bytes > this.limit && this.chunks.length > 1) {
      const dropped = this.chunks.shift();
      if (dropped) this.bytes -= dropped.length;
    }
    return copy;
  }

  /** Everything kept, oldest first, as one contiguous copy. */
  read(): Uint8Array {
    if (this.chunks.length === 1) return this.chunks[0]!.slice();
    const out = new Uint8Array(this.bytes);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  clear(): void {
    this.chunks = [];
    this.bytes = 0;
  }
}

interface ShellRuntime {
  info: ShellSessionInfo;
  ring: ByteRing;
  listeners: Set<(bytes: Uint8Array) => void>;
  pty: Pty | null;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function bootStageLabel(stage: string): string {
  switch (stage) {
    case "support":
      return t("kernel.stage.support");
    case "download":
      return t("kernel.stage.download");
    case "compile":
      return t("kernel.stage.compile");
    case "memory":
      return t("kernel.stage.memory");
    case "boot":
      return t("kernel.stage.boot");
    default:
      return stage;
  }
}

function describeBootFailure(error: unknown): string {
  if (isAbortError(error)) return t("kernel.bootCancelled");
  if (error instanceof BootError) {
    return t("kernel.bootFailedWhile", {
      stage: bootStageLabel(error.stage),
      detail: error.message,
    });
  }
  return t("kernel.bootFailed", { detail: describeError(error) });
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** BootProgress -> one line and an optional fraction for the progress bar. */
function describeProgress(progress: BootProgress): BootProgressState {
  switch (progress.stage) {
    case "worker":
      return {
        stage: "worker",
        fraction: null,
        loaded: null,
        total: null,
        message: progress.jspi
          ? t("kernel.progress.workerJspi")
          : t("kernel.progress.workerNoJspi"),
      };
    case "download": {
      const isKernel = progress.what === "kernel";
      const total = progress.total > 0 ? progress.total : null;
      return {
        stage: "download",
        fraction: total ? Math.min(1, progress.loaded / total) : null,
        loaded: progress.loaded,
        total,
        message: total
          ? t(isKernel ? "kernel.progress.downloadKernel" : "kernel.progress.downloadInitrd", {
              loaded: formatBytes(progress.loaded),
              total: formatBytes(total),
            })
          : t(
              isKernel
                ? "kernel.progress.downloadKernelUnknown"
                : "kernel.progress.downloadInitrdUnknown",
            ),
      };
    }
    case "compile":
      return {
        stage: "compile",
        fraction: null,
        loaded: null,
        total: null,
        message: t("kernel.progress.compile"),
      };
    case "compiled":
      return {
        stage: "compiled",
        fraction: null,
        loaded: null,
        total: null,
        message: t("kernel.progress.compiled", { ms: progress.ms }),
      };
    case "memory": {
      const requested =
        progress.requestedMiB !== progress.mib
          ? t("kernel.progress.memoryRequested", { mib: progress.requestedMiB })
          : "";
      const fallbacks = progress.failures.length
        ? t("kernel.progress.memoryFallbacks", { count: progress.failures.length })
        : "";
      return {
        stage: "memory",
        fraction: null,
        loaded: null,
        total: null,
        message: t("kernel.progress.memory", {
          mib: progress.mib,
          requested,
          fallbacks,
        }),
      };
    }
    case "instantiate":
      return {
        stage: "instantiate",
        fraction: null,
        loaded: null,
        total: null,
        message: t("kernel.progress.instantiate"),
      };
    case "start":
      return {
        stage: "start",
        fraction: null,
        loaded: null,
        total: null,
        message: t("kernel.progress.starting", { cmdline: progress.cmdline }),
      };
    default: {
      const stage = (progress as { stage: BootProgress["stage"] }).stage;
      return {
        stage,
        fraction: null,
        loaded: null,
        total: null,
        message: t("kernel.progress.booting"),
      };
    }
  }
}

/** Resolve "./assets/unkernel.wasm.gz" against the page; the bare relative path when there is no page. */
function resolveKernelUrl(href: string | null): URL | string {
  if (!href) return KERNEL_ASSET_PATH;
  try {
    return new URL(KERNEL_ASSET_PATH, href);
  } catch {
    return KERNEL_ASSET_PATH;
  }
}

/** Resolve the distro image against the page (absolute URLs pass through). */
function resolveDistroUrl(url: string, href: string | null): string {
  if (!href) return url;
  try {
    return new URL(url, href).href;
  } catch {
    return url;
  }
}

/** Wait for a kernel to exit, or ms to pass: the exit result, or null on timeout. */
async function waitForExit(exited: Promise<ExitResult>, ms: number): Promise<ExitResult | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  const settled = exited.then(
    (result) => result,
    (error: unknown): ExitResult => ({ kind: "fatal", code: 255, reason: describeError(error), error }),
  );
  try {
    return await Promise.race([settled, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * One kernel at a time, from preflight to stop. Construct it through
 * createKernelController() (or the kernelController singleton) and never call
 * boot() on import.
 */
export class KernelController {
  private readonly deps: KernelControllerDeps;
  private readonly consoleRing: ByteRing;

  private currentStatus: KernelStatus = "idle";
  private detail = t("kernel.initialDetail");
  private problems: string[] = [];
  private notice: string | null = null;
  private noticeTone: "warn" | "error" = "warn";
  private progress: BootProgressState | null = null;
  private preflight: PreflightDiagnostics | null = null;
  private distro: { id: string; name: string; url: string | null } | null = null;
  private memoryMiB: number | null = null;
  private exit: KernelExitState | null = null;
  private logLines: string[] = [];
  private activeTab = "console";

  private vm: WorkerKernel | null = null;
  private network: KernelSnapshotState["network"] = null;
  private netEnabled = false;
  private netStats: NetStatsSnapshot | null = null;
  private netStatsTimer: ReturnType<typeof setInterval> | null = null;
  private outputOff: (() => void) | null = null;
  private bootAbort: AbortController | null = null;
  private diskLock: DiskLock | null = null;
  private plannedDisks: DiskSpec[] = [];

  private consoleListeners = new Set<(bytes: Uint8Array) => void>();
  private shells: ShellRuntime[] = [];
  private shellSeq = 0;
  private nextShellSeat = 2; // the console is seat 1
  private listeners = new Set<(state: KernelSnapshotState) => void>();
  private state: KernelSnapshotState;

  constructor(deps: Partial<KernelControllerDeps> = {}) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
    this.consoleRing = new ByteRing(CONSOLE_LIMIT_BYTES);
    this.state = this.buildSnapshot();
  }

  /** The current status (a shortcut for getSnapshot().status). */
  get status(): KernelStatus {
    return this.currentStatus;
  }

  /**
   * The live kernel handle while an instance runs (null otherwise). The file
   * helpers (uploadFile in runtime/files.ts) take a KernelHandle; the UI
   * passes this to them and never stores it beyond the running state.
   */
  get kernel(): WorkerKernel | null {
    return this.currentStatus === "running" ? this.vm : null;
  }

  // --- subscription -------------------------------------------------------

  /** Subscribe to state changes (useSyncExternalStore's subscribe). Returns the unsubscribe function. */
  subscribe(listener: (state: KernelSnapshotState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The current snapshot; the same object until something visible changes. */
  getSnapshot(): KernelSnapshotState {
    return this.state;
  }

  private buildSnapshot(): KernelSnapshotState {
    return {
      status: this.currentStatus,
      detail: this.detail,
      problems: [...this.problems],
      notice: this.notice,
      noticeTone: this.noticeTone,
      preflight: this.preflight,
      distro: this.distro,
      memoryMiB: this.memoryMiB,
      network: this.network,
      netStats: this.netStats,
      disks: this.snapshotDisks(),
      progress: this.progress,
      shells: this.shells.map((shell) => ({ ...shell.info })),
      activeTab: this.activeTab,
      exit: this.exit,
      log: [...this.logLines],
    };
  }

  private snapshotDisks(): DiskRuntimeState[] {
    const live = this.vm?.disks;
    if (live && live.length > 0) {
      return live.map((disk) => {
        const spec = this.plannedDisks[disk.index];
        // The mode we booted with is authoritative: a snapshot-mode data disk
        // never saves, whatever the SDK's flush counters say.
        const dataMode = spec && spec.kind === "data" ? (spec.mode ?? "persistent") : null;
        return {
          index: disk.index,
          kind: disk.kind,
          mode: dataMode,
          persistent: dataMode ? dataMode === "persistent" : disk.persistent,
          sizeBytes: disk.size,
          overlayBlocks: disk.overlayBlocks ?? null,
        };
      });
    }
    return this.plannedDisks.map((spec, index) => ({
      index,
      kind: spec.kind,
      mode: spec.kind === "data" ? (spec.mode ?? "persistent") : null,
      persistent: spec.kind === "data" ? (spec.mode ?? "persistent") === "persistent" : false,
      sizeBytes: null,
      overlayBlocks: null,
    }));
  }

  private emit(): void {
    this.state = this.buildSnapshot();
    for (const listener of [...this.listeners]) listener(this.state);
  }

  private setStatus(status: KernelStatus, detail: string): void {
    this.currentStatus = status;
    this.detail = detail;
  }

  private logLine(message: string): void {
    this.logLines.push(message);
    if (this.logLines.length > MAX_LOG_LINES) {
      this.logLines.splice(0, this.logLines.length - MAX_LOG_LINES);
    }
    this.emit();
  }

  // --- boot ---------------------------------------------------------------

  /**
   * Run preflight and boot the kernel. Explicit user action only: this is the
   * one place that downloads the WASM kernel and the distro image. Without
   * JSPI it stops at "unsupported" and downloads nothing. Cancellable with
   * cancelBoot() while preflight or booting.
   */
  async boot(prefs: Preferences, displayAdapter: DisplayAdapter = NoopDisplayAdapter): Promise<void> {
    if (
      this.currentStatus === "preflight" ||
      this.currentStatus === "booting" ||
      this.currentStatus === "running" ||
      this.currentStatus === "stopping"
    ) {
      return; // one instance at a time; the UI disables Start while one runs
    }

    this.releaseDiskLock();
    this.resetForBoot();
    this.setStatus("preflight", t("kernel.checkingSupport"));
    this.emit();

    const abort = new AbortController();
    this.bootAbort = abort;

    let preflight: PreflightDiagnostics;
    try {
      preflight = await this.deps.runPreflight();
    } catch (error) {
      this.bootAbort = null;
      this.problems = [describeError(error)];
      this.setStatus(
        "error",
        t("kernel.supportCheckFailed", { detail: describeError(error) }),
      );
      this.emit();
      return;
    }
    this.preflight = preflight;

    if (!preflight.support.ok) {
      this.bootAbort = null;
      this.problems = preflight.support.problems.length
        ? [...preflight.support.problems]
        : [t("kernel.unsupportedProblem")];
      this.setStatus(
        "unsupported",
        t("kernel.unsupportedDetail", { hint: t("kernel.browserHint") }),
      );
      this.emit();
      return;
    }

    if (abort.signal.aborted) {
      this.finishCancelled();
      return;
    }

    const distro = this.deps.resolveDistro(prefs.selectedDistroId, prefs.customDistros);
    this.distro = { id: distro.id, name: distro.name, url: distro.url };

    // Validate networking before touching Web Locks or starting the guest.
    let net: NetSpec | undefined;
    try {
      net = this.deps.buildNetSpec(prefs.wispUrl, prefs.fetchRoutes);
    } catch (error) {
      this.bootAbort = null;
      this.problems = [describeError(error)];
      this.setStatus(
        "error",
        t("kernel.networkInvalid", { detail: describeError(error) }),
      );
      this.emit();
      return;
    }
    this.netEnabled = net !== undefined;
    this.network = { wispUrl: prefs.wispUrl, routeCount: prefs.fetchRoutes.length };

    if (prefs.persistData) {
      let lock: DiskLock;
      try {
        lock = await this.deps.acquireDiskLock();
      } catch (error) {
        // An unknown lock state must not write the shared disk: run on a snapshot.
        lock = { held: false, how: "not available", why: error };
      }
      this.diskLock = lock;
      this.plannedDisks = [{ kind: "data", template: "bundled", mode: lock.held ? "persistent" : "snapshot" }];
      if (!lock.held) {
        this.notice =
          lock.how === "not available"
            ? t("kernel.lockUnavailableNotice")
            : t("kernel.lockHeldNotice", { how: lock.how });
        this.noticeTone = "warn";
      }
    } else {
      this.plannedDisks = [];
    }

    if (abort.signal.aborted) {
      this.finishCancelled();
      return;
    }

    this.memoryMiB = prefs.memoryMiB ?? this.deps.autoMemoryMiB().mib;

    const href = this.deps.locationHref();
    const kernelUrl = resolveKernelUrl(href);
    const distroUrl = distro.url ? resolveDistroUrl(distro.url, href) : undefined;

    this.setStatus("booting", t("kernel.booting", { distro: distro.name }));
    this.progress = null;
    this.emit();

    const options: CreateKernelOptions & { worker: true } = {
      worker: true,
      cpus: 1,
      kernel: kernelUrl,
      memoryMiB: this.memoryMiB,
      disks: this.plannedDisks,
      ...(distroUrl ? { distro: distroUrl } : {}),
      ...(net ? { net } : {}),
      signal: abort.signal,
      onProgress: (progress) => {
        this.progress = describeProgress(progress);
        this.emit();
      },
      onDiskError: (index, error) => {
        this.notice = t("kernel.diskSaveError", {
          index,
          detail: describeError(error),
        });
        this.noticeTone = "error";
        this.emit();
      },
      log: (message) => this.logLine(message),
      ...displayAdapter.bootOptions(),
    };

    try {
      const vm = await this.deps.createKernel(options);
      if (abort.signal.aborted) {
        // Cancelled while createKernel() was still resolving: do not adopt it.
        await vm.stop({ code: 255, reason: "boot cancelled" }).catch(() => {});
        this.finishCancelled();
        return;
      }
      this.adopt(vm);
    } catch (error) {
      if (abort.signal.aborted || isAbortError(error)) {
        this.finishCancelled();
        return;
      }
      this.bootAbort = null;
      this.releaseDiskLock();
      const message = describeBootFailure(error);
      this.problems = [message];
      this.setStatus("error", t("kernel.bootErrorHint", { detail: message }));
      this.progress = null;
      this.emit();
    }
  }

  /** Abort a boot in progress (preflight or booting). A running kernel is not affected. */
  cancelBoot(): void {
    if (this.currentStatus !== "preflight" && this.currentStatus !== "booting") return;
    this.detail = t("kernel.cancelling");
    this.emit();
    this.bootAbort?.abort(new Error("boot cancelled by the user"));
  }

  private releaseDiskLock(): void {
    this.diskLock?.release?.();
    this.diskLock = null;
  }

  private finishCancelled(): void {
    this.bootAbort = null;
    this.releaseDiskLock();
    this.progress = null;
    this.setStatus("stopped", t("kernel.cancelled"));
    this.emit();
  }

  private resetForBoot(): void {
    this.resetNetwork();
    this.problems = [];
    this.notice = null;
    this.noticeTone = "warn";
    this.progress = null;
    this.exit = null;
    this.logLines = [];
    this.memoryMiB = null;
    this.plannedDisks = [];
    this.consoleRing.clear();
    this.shells = [];
    this.shellSeq = 0;
    this.nextShellSeat = 2;
    this.activeTab = "console";
  }

  private adopt(vm: WorkerKernel): void {
    this.vm = vm;
    this.bootAbort = null;
    this.memoryMiB = vm.memoryMiB ?? this.memoryMiB;
    this.progress = null;
    this.setStatus(
      "running",
      t("kernel.running", {
        distro: this.distro?.name ?? "Linux",
        mib: this.memoryMiB ?? "?",
      }),
    );
    this.outputOff = vm.onOutput((bytes) => this.pushConsole(bytes));
    void vm.exited.then(
      (exit) => this.handleExit(vm, exit),
      (error: unknown) =>
        this.handleExit(vm, { kind: "fatal", code: 255, reason: describeError(error), error }),
    );
    if (this.netEnabled) {
      this.refreshNetStats(vm);
      this.netStatsTimer = setInterval(() => {
        if (this.currentStatus === "running" && this.refreshNetStats(vm)) this.emit();
      }, 2000);
    }
    this.emit();
  }

  private refreshNetStats(vm: WorkerKernel): boolean {
    const net = typeof vm.stats === "function" ? vm.stats()?.net : undefined;
    const previous = this.netStats;
    if (
      net?.rx === previous?.rx &&
      net?.tx === previous?.tx &&
      net?.tcpOpened === previous?.tcpOpened &&
      net?.udpOpened === previous?.udpOpened &&
      net?.dns === previous?.dns
    ) return false;
    this.netStats = net ? { ...net } : null;
    return true;
  }

  private resetNetwork(): void {
    if (this.netStatsTimer !== null) clearInterval(this.netStatsTimer);
    this.netStatsTimer = null;
    this.netStats = null;
    this.netEnabled = false;
    this.network = null;
  }

  private handleExit(vm: WorkerKernel, exit: ExitResult): void {
    if (this.vm !== vm) return; // already handled (stop() and exited both report it)
    this.resetNetwork();
    this.outputOff?.();
    this.outputOff = null;
    this.vm = null;
    this.bootAbort = null;
    this.releaseDiskLock();
    this.dropShells();
    this.exit = { kind: exit.kind, code: exit.code, reason: exit.reason };
    this.progress = null;

    switch (exit.kind) {
      case "halt":
        this.setStatus(
          "stopped",
          exit.code === 2
            ? t("kernel.exitRestart")
            : exit.code === 1
              ? t("kernel.exitHalted")
              : t("kernel.exitPoweredOff"),
        );
        break;
      case "stopped":
        this.setStatus("stopped", t("kernel.exitStopped"));
        break;
      case "panic":
        this.problems = [exit.reason];
        this.setStatus("error", t("kernel.exitPanic", { reason: exit.reason }));
        break;
      case "trap":
        this.problems = [exit.reason];
        this.setStatus("error", t("kernel.exitTrap", { reason: exit.reason }));
        break;
      case "fatal":
        this.problems = [exit.reason];
        this.setStatus("error", t("kernel.exitFatal", { reason: exit.reason }));
        break;
    }
    this.emit();
  }

  // --- console ------------------------------------------------------------

  /** Console output from now on. Bytes arrive already copied and safe to keep. */
  subscribeConsole(listener: (bytes: Uint8Array) => void): () => void {
    this.consoleListeners.add(listener);
    return () => {
      this.consoleListeners.delete(listener);
    };
  }

  /**
   * The console output kept so far (bounded). A terminal that mounts late
   * should read this and subscribeConsole() in the same synchronous block,
   * so no byte is lost or replayed between the two calls.
   */
  getConsoleHistory(): Uint8Array {
    return this.consoleRing.read();
  }

  /** Type into the guest console (no-op unless a kernel runs). */
  writeConsole(data: string | Uint8Array): void {
    this.vm?.write(data);
  }

  /** Set the console window size (the guest's foreground process gets SIGWINCH). */
  resizeConsole(cols: number, rows: number): void {
    this.vm?.resize(cols, rows);
  }

  private pushConsole(bytes: Uint8Array): void {
    const copy = this.consoleRing.push(bytes);
    for (const listener of [...this.consoleListeners]) listener(copy);
  }

  // --- PTY shells ---------------------------------------------------------

  /** Open a PTY shell (the guest's login shell); at most MAX_SHELLS at once. */
  async openShell(cols: number, rows: number): Promise<ShellSessionInfo> {
    const vm = this.vm;
    if (!vm || this.currentStatus !== "running") {
      throw new Error(t("kernel.shellNeedsInstance"));
    }
    if (this.shells.length >= MAX_SHELLS) {
      throw new Error(t("kernel.shellLimit", { max: MAX_SHELLS }));
    }

    const id = `shell-${++this.shellSeq}`;
    const seat = this.nextShellSeat++;
    const shell: ShellRuntime = {
      info: {
        id,
        number: seat,
        title: t("terminal.shellTitle", { number: seat }),
        status: "opening",
        cols,
        rows,
        pid: null,
        pts: null,
        exitCode: null,
      },
      ring: new ByteRing(SHELL_LIMIT_BYTES),
      listeners: new Set(),
      pty: null,
    };
    this.shells.push(shell);
    this.activeTab = id;
    this.emit();

    try {
      const pty = await vm.spawn(undefined, [], { cols, rows });
      if (this.vm !== vm || !this.shells.includes(shell)) {
        // The instance stopped (or the tab was closed) while the pty was opening.
        await pty.close().catch(() => {});
        throw new Error(t("kernel.shellClosedEarly"));
      }
      shell.pty = pty;
      shell.info.pid = pty.pid;
      shell.info.pts = pty.pts;
      shell.info.status = "open";
      void this.pumpShell(shell, pty);
      this.emit();
      return { ...shell.info };
    } catch (error) {
      this.shells = this.shells.filter((entry) => entry !== shell);
      if (this.activeTab === id) this.activeTab = "console";
      this.emit();
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  /**
   * Activate a tab: "console" or an open shell id. Unknown or closed shell
   * ids are ignored, so a stale tab selection cannot point at nothing.
   */
  selectTab(id: string): void {
    if (id !== "console" && !this.findShell(id)) return;
    if (this.activeTab === id) return;
    this.activeTab = id;
    this.emit();
  }

  /** The output kept for a shell (empty when it is unknown or has none yet). */
  getShellHistory(id: string): Uint8Array {
    const shell = this.findShell(id);
    return shell ? shell.ring.read() : new Uint8Array(0);
  }

  /** A shell's output from now on; unknown ids subscribe nothing. */
  subscribeShell(id: string, listener: (bytes: Uint8Array) => void): () => void {
    const shell = this.findShell(id);
    if (!shell) return () => {};
    shell.listeners.add(listener);
    return () => {
      shell.listeners.delete(listener);
    };
  }

  /** Type into a shell's pty. */
  async writeShell(id: string, data: string | Uint8Array): Promise<void> {
    const shell = this.findShell(id);
    if (!shell?.pty) throw new Error(t("kernel.shellNotOpen", { id }));
    await shell.pty.write(data);
  }

  /** Resize a shell's pty (the guest's foreground process gets SIGWINCH). */
  resizeShell(id: string, cols: number, rows: number): void {
    const shell = this.findShell(id);
    if (!shell?.pty) return;
    shell.pty.resize(cols, rows);
    shell.info.cols = cols;
    shell.info.rows = rows;
  }

  /** Hang up a shell (SIGHUP) and drop its tab. */
  async closeShell(id: string): Promise<void> {
    const shell = this.findShell(id);
    if (!shell) return;
    await shell.pty?.close().catch(() => {});
    this.removeShell(shell);
  }

  private findShell(id: string): ShellRuntime | undefined {
    return this.shells.find((shell) => shell.info.id === id);
  }

  private async pumpShell(shell: ShellRuntime, pty: Pty): Promise<void> {
    try {
      const reader = pty.output.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          const copy = shell.ring.push(value);
          for (const listener of [...shell.listeners]) listener(copy);
        }
      }
    } catch {
      // The stream ends with an error when the session fails; ended carries it.
    } finally {
      await pty.ended.catch(() => null);
      this.removeShell(shell);
    }
  }

  private removeShell(shell: ShellRuntime): void {
    shell.info.status = "closed";
    shell.info.exitCode = shell.pty?.exitCode ?? null;
    const before = this.shells.length;
    this.shells = this.shells.filter((entry) => entry !== shell);
    if (this.activeTab === shell.info.id) this.activeTab = "console";
    if (this.shells.length !== before) this.emit();
  }

  /** The kernel ended: every pty died with it. */
  private dropShells(): void {
    this.shells = [];
    this.activeTab = "console";
  }

  // --- lifecycle ----------------------------------------------------------

  /** Ask the guest to flush its file systems and persistent disks. */
  async sync(opts?: { timeout?: number }): Promise<boolean> {
    const vm = this.vm;
    if (!vm || this.currentStatus !== "running") return false;
    const ok = await vm.sync(opts);
    this.emit(); // disk counters refresh
    return ok;
  }

  /**
   * Clean shutdown: run the guest's poweroff and wait up to POWEROFF_TIMEOUT_MS
   * for vm.exited. Resolves true when the guest exited; false when it is still
   * running, with a notice pointing at Force Stop.
   */
  async poweroff(): Promise<boolean> {
    const vm = this.vm;
    if (!vm || this.currentStatus === "stopping") return false;
    this.setStatus("stopping", t("kernel.poweringOff"));
    this.emit();

    await this.requestGuestPoweroff(vm);
    const exit = await waitForExit(vm.exited, POWEROFF_TIMEOUT_MS);
    if (exit) {
      this.handleExit(vm, exit);
      return true;
    }
    if (this.vm === vm) {
      this.setStatus("running", t("kernel.stillRunning"));
      this.notice = t("kernel.poweroffTimeout", {
        seconds: POWEROFF_TIMEOUT_MS / 1000,
      });
      this.noticeTone = "warn";
      this.emit();
    }
    return false;
  }

  /** `/sbin/poweroff`, else the PATH applet, else the command typed on the console. */
  private async requestGuestPoweroff(vm: WorkerKernel): Promise<void> {
    for (const command of ["/sbin/poweroff", "poweroff"]) {
      try {
        await vm.exec(command, [], { timeout: 5000 });
        return;
      } catch {
        // Not in this image, or the kernel was already exiting.
      }
      if (this.vm !== vm) return;
      if (await waitForExit(vm.exited, 400)) return;
    }
    try {
      vm.write("poweroff\n");
    } catch {
      // The vm.exited watch in poweroff() reports what happened.
    }
  }

  /** Last resort: one 3 s sync, then vm.stop() (no clean shutdown). */
  async forceStop(): Promise<void> {
    const vm = this.vm;
    if (!vm) {
      if (this.currentStatus === "preflight" || this.currentStatus === "booting") this.cancelBoot();
      return;
    }
    this.setStatus("stopping", t("kernel.forceStopping"));
    this.emit();

    try {
      await vm.sync({ timeout: FORCE_STOP_SYNC_TIMEOUT_MS });
    } catch {
      // Best effort: the disk may lose the last writes, which Force Stop accepts.
    }

    let exit: ExitResult;
    try {
      exit = await vm.stop();
    } catch (error) {
      exit = { kind: "fatal", code: 255, reason: describeError(error), error };
    }
    this.handleExit(vm, exit);
  }

  /**
   * Export the running /data disk as a .kwsparse.gz download: sync first,
   * then vm.exportDisk(0) (the /data disk is disks[0]; the distro image is
   * attached before it and does not count).
   */
  async exportRunningDataDisk(): Promise<KwsparseDownload> {
    const vm = this.vm;
    if (!vm || this.currentStatus !== "running") {
      throw new Error(t("kernel.exportNeedsRunning"));
    }
    if (!this.plannedDisks.some((spec) => spec.kind === "data")) {
      throw new Error(t("kernel.exportNoDisk"));
    }
    await vm.sync();
    const { parts, blocks } = await vm.exportDisk(0);
    return this.deps.downloadKwsparse(parts, blocks);
  }
}

/** A controller with the real SDK/browser dependencies, or replacements for tests. */
export function createKernelController(deps: Partial<KernelControllerDeps> = {}): KernelController {
  return new KernelController(deps);
}

/** The app-wide controller (created without side effects; boot() is still explicit). */
export const kernelController = new KernelController();
