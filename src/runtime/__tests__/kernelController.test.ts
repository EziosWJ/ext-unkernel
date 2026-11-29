import { describe, expect, it, vi } from "vitest";
import type { CreateKernelOptions, DiskSpec, ExecResult, ExitResult, PtyEnd, WorkerKernel } from "unkernel/web";
import { resolveDistro } from "../distros";
import { defaultPreferences } from "../preferences";
import { buildNetSpec } from "../network";
import type { PreflightDiagnostics } from "../preflight";
import {
  MAX_SHELLS,
  createKernelController,
  kernelController,
  type KernelControllerDeps,
  type KernelFactory,
} from "../kernelController";

function normalPreflight(): PreflightDiagnostics {
  return {
    support: { ok: true, wasm: true, bigint: true, jspi: true, memory64: true, problems: [] },
    crossOriginIsolated: false,
    isSecureContext: true,
    hasIndexedDB: true,
    smpBlocker: "cross-origin isolation is off",
    hardwareConcurrency: 8,
    userAgent: "vitest",
  };
}

interface FakePty {
  pid: number;
  /** The `pts` the fake kernel assigned, not the pty id: 1 is /dev/pts/1. */
  pts: number;
  cols: number;
  rows: number;
  exitCode: number | null;
  output: ReadableStream<Uint8Array>;
  write: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  ended: Promise<PtyEnd>;
  emit(bytes: Uint8Array): void;
}

function createFakePty(n: number): FakePty {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  let finish!: (end: PtyEnd) => void;
  const ended = new Promise<PtyEnd>((resolve) => {
    finish = resolve;
  });
  const output = new ReadableStream<Uint8Array>({
    start(controller) {
      stream = controller;
    },
  });
  let closed = false;
  return {
    pid: 1000 + n,
    pts: n,
    cols: 80,
    rows: 24,
    exitCode: 0,
    output,
    ended,
    write: vi.fn(async () => {}),
    resize: vi.fn(),
    close: vi.fn(async () => {
      if (closed) return;
      closed = true;
      stream.close();
      finish({ type: "closed" });
    }),
    emit(bytes: Uint8Array) {
      stream.enqueue(bytes);
    },
  };
}

function createFakeKernel() {
  let finishExit!: (result: ExitResult) => void;
  const exited = new Promise<ExitResult>((resolve) => {
    finishExit = resolve;
  });
  let outputListener: ((bytes: Uint8Array) => void) | null = null;
  const ptys: FakePty[] = [];

  const kernel = {
    cmdline: "console=hvc0 root=/dev/wda rw",
    memoryMiB: 512,
    memory64: false,
    exited,
    onOutput: vi.fn((listener: (bytes: Uint8Array) => void) => {
      outputListener = listener;
      return () => {
        outputListener = null;
      };
    }),
    write: vi.fn(),
    resize: vi.fn(),
    sync: vi.fn(async () => true),
    stop: vi.fn(async () => {
      const result: ExitResult = { kind: "stopped", code: 0, reason: "stopped by the host" };
      finishExit(result);
      return result;
    }),
    spawn: vi.fn(async () => {
      const pty = createFakePty(ptys.length + 1);
      ptys.push(pty);
      return pty;
    }),
    exec: vi.fn(
      async (): Promise<ExecResult<string>> => ({ stdout: "", stderr: "", exitCode: 0, signal: null }),
    ),
    exportDisk: vi.fn(async () => ({ size: 64 * 1024 * 1024, blocks: 3, parts: [] as BlobPart[] })),
    disks: [
      {
        index: 0,
        kind: "data",
        size: 64 * 1024 * 1024,
        readOnly: false,
        persistent: true,
        flushSeq: 2,
        saving: false,
        overlayBlocks: 4,
      },
    ],
  };

  return {
    kernel,
    ptys,
    emitOutput: (bytes: Uint8Array) => outputListener?.(bytes),
    exitWith: (result: ExitResult) => finishExit(result),
  };
}

type FakeKernel = ReturnType<typeof createFakeKernel>["kernel"];

/** A WorkerKernel view whose disks are those boot() asked for (as the real SDK's are). */
function kernelView(fake: FakeKernel, options: CreateKernelOptions & { worker: true }): WorkerKernel {
  const specs = (options.disks ?? []) as DiskSpec[];
  return {
    ...fake,
    disks: specs.map((spec, index) => ({
      index,
      kind: spec.kind,
      size: 64 * 1024 * 1024,
      readOnly: false,
      persistent: spec.kind === "data" ? (spec.mode ?? "persistent") === "persistent" : true,
      flushSeq: 2,
      saving: false,
      overlayBlocks: 4,
    })),
  } as unknown as WorkerKernel;
}

/** createKernel as boot() calls it, returning the fake kernel the test can drive. */
function makeCreateKernel(fake: ReturnType<typeof createFakeKernel>) {
  return vi.fn<KernelFactory>(async (options) => kernelView(fake.kernel, options));
}

function baseDeps(kernel: FakeKernel): KernelControllerDeps {
  return {
    createKernel: async () => kernel as unknown as WorkerKernel,
    runPreflight: async () => normalPreflight(),
    acquireDiskLock: async () => ({ held: true, how: "Web Locks" }),
    resolveDistro,
    buildNetSpec: () => undefined,
    downloadKwsparse: async (_parts: BlobPart[], blocks: number) => ({
      name: "kwdata.kwsparse.gz",
      blocks,
      bytes: 1,
    }),
    autoMemoryMiB: () => ({ mib: 512, why: "test" }),
    locationHref: () => null,
  };
}

function createFakeDiskLock() {
  let held = false;
  const release = vi.fn(() => {
    held = false;
  });
  const acquireDiskLock = vi.fn(async () => {
    if (held) return { held: false, how: "Web Locks" };
    held = true;
    return { held: true, how: "Web Locks", release };
  });
  return { acquireDiskLock, release };
}

/** The options boot() handed to createKernel on its first call. */
function bootOptions(createKernel: {
  mock: { calls: Array<[CreateKernelOptions & { worker: true }]> };
}): CreateKernelOptions & { worker: true } {
  return createKernel.mock.calls[0]![0];
}

describe("KernelController state machine", () => {
  it("exports a singleton that has not booted on import", () => {
    const state = kernelController.getSnapshot();
    expect(state.status).toBe("idle");
    expect(state.disks).toEqual([]);
    expect(state.netStats).toBeNull();
    expect(state.log).toEqual([]);
    expect(kernelController.getSnapshot()).toBe(state); // stable for useSyncExternalStore
  });

  it("stops at unsupported with clear problems and downloads nothing when JSPI is missing", async () => {
    const createKernel = vi.fn<KernelFactory>(async () => {
      throw new Error("must not boot");
    });
    const buildNetSpec = vi.fn(() => undefined);
    const controller = createKernelController({
      runPreflight: async () => ({
        ...normalPreflight(),
        support: {
          ok: false,
          wasm: true,
          bigint: true,
          jspi: false,
          memory64: true,
          problems: ["JSPI: WebAssembly.Suspending and WebAssembly.promising are missing."],
        },
      }),
      createKernel,
      buildNetSpec,
    });

    await controller.boot(defaultPreferences());

    const state = controller.getSnapshot();
    expect(state.status).toBe("unsupported");
    expect(state.problems).toEqual([
      "JSPI: WebAssembly.Suspending and WebAssembly.promising are missing.",
    ]);
    expect(state.detail).toContain("Chrome");
    expect(state.progress).toBeNull();
    expect(createKernel).not.toHaveBeenCalled();
    expect(buildNetSpec).not.toHaveBeenCalled();
  });

  it("boots into running with the documented createKernel baseline", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const controller = createKernelController({ ...baseDeps(fake.kernel), createKernel });
    const before = controller.getSnapshot();
    expect(controller.getSnapshot()).toBe(before);

    await controller.boot(defaultPreferences());

    const state = controller.getSnapshot();
    expect(state).not.toBe(before);
    expect(state.status).toBe("running");
    expect(state.memoryMiB).toBe(512);
    expect(state.distro).toMatchObject({ id: "alpine", name: "Alpine Linux" });
    expect(state.detail).toContain("Alpine Linux");
    expect(createKernel).toHaveBeenCalledTimes(1);

    const options = bootOptions(createKernel);
    expect(options).toMatchObject({ worker: true, cpus: 1, memoryMiB: 512 });
    expect(options.kernel).toBe("./assets/unkernel.wasm.gz");
    expect(options.distro).toBe("./distros/alpine.erofs");
    expect(options.disks).toEqual([{ kind: "data", template: "bundled", mode: "persistent" }]);
    expect(options.net).toBeUndefined();
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("falls back to a memory snapshot with a notice when another tab holds the disk lock", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const controller = createKernelController({
      ...baseDeps(fake.kernel),
      createKernel,
      acquireDiskLock: async () => ({ held: false, how: "Web Locks" }),
    });

    await controller.boot(defaultPreferences());

    const state = controller.getSnapshot();
    expect(state.status).toBe("running");
    expect(state.disks).toHaveLength(1);
    expect(state.disks[0]).toMatchObject({ kind: "data", mode: "snapshot", persistent: false });
    expect(state.notice).toMatch(/another tab/i);
    expect(state.notice).toMatch(/snapshot/i);
    expect(bootOptions(createKernel).disks).toEqual([
      { kind: "data", template: "bundled", mode: "snapshot" },
    ]);
  });

  it("releases the disk lock on force stop and restarts in persistent mode", async () => {
    const first = createFakeKernel();
    const second = createFakeKernel();
    const createKernel = makeCreateKernel(second).mockImplementationOnce(async (options) =>
      kernelView(first.kernel, options),
    );
    const { acquireDiskLock, release } = createFakeDiskLock();
    const controller = createKernelController({ ...baseDeps(first.kernel), createKernel, acquireDiskLock });

    await controller.boot(defaultPreferences());
    expect(release).not.toHaveBeenCalled();
    await controller.forceStop();
    expect(controller.status).toBe("stopped");
    expect(release).toHaveBeenCalledTimes(1);

    await controller.boot(defaultPreferences());
    expect(controller.getSnapshot()).toMatchObject({
      status: "running",
      disks: [{ kind: "data", mode: "persistent", persistent: true }],
      notice: null,
    });
  });

  it("attaches no disk in temporary mode", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const acquireDiskLock = vi.fn(async () => ({ held: true, how: "Web Locks" }));
    const controller = createKernelController({
      ...baseDeps(fake.kernel),
      createKernel,
      acquireDiskLock,
    });

    await controller.boot({ ...defaultPreferences(), persistData: false });

    expect(acquireDiskLock).not.toHaveBeenCalled();
    expect(bootOptions(createKernel).disks).toEqual([]);
    expect(controller.getSnapshot().disks).toEqual([]);
  });

  it("sets error and releases the disk lock when createKernel rejects", async () => {
    const fake = createFakeKernel();
    const { acquireDiskLock, release } = createFakeDiskLock();
    const createKernel = makeCreateKernel(fake).mockImplementationOnce(async () => {
      throw new Error("kernel download failed (HTTP 404)");
    });
    const controller = createKernelController({
      ...baseDeps(fake.kernel),
      createKernel,
      acquireDiskLock,
    });

    await controller.boot(defaultPreferences());

    const state = controller.getSnapshot();
    expect(state.status).toBe("error");
    expect(state.detail).toContain("kernel download failed (HTTP 404)");
    expect(state.problems).toEqual([expect.stringContaining("kernel download failed (HTTP 404)")]);
    expect(release).toHaveBeenCalledTimes(1);

    await controller.boot(defaultPreferences());
    expect(controller.getSnapshot()).toMatchObject({
      status: "running",
      disks: [{ kind: "data", mode: "persistent", persistent: true }],
      notice: null,
    });
  });

  it("rejects an unusable Wisp URL before downloading", async () => {
    const createKernel = vi.fn<KernelFactory>(async () => {
      throw new Error("must not boot");
    });
    const controller = createKernelController({
      ...baseDeps(createFakeKernel().kernel),
      createKernel,
      buildNetSpec: () => {
        throw new Error("Wisp servers must use ws:// or wss://");
      },
    });

    await controller.boot({ ...defaultPreferences(), wispUrl: "https://example.com" });

    const state = controller.getSnapshot();
    expect(state.status).toBe("error");
    expect(state.detail).toContain("Wisp servers must use ws:// or wss://");
    expect(createKernel).not.toHaveBeenCalled();
  });

  it("passes fetch routes to buildNetSpec and boots a routes-only configuration", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const buildNetwork = vi.fn(buildNetSpec);
    const controller = createKernelController({
      ...baseDeps(fake.kernel), createKernel, buildNetSpec: buildNetwork,
    });
    const fetchRoutes = [{ id: "docs", host: "docs.test", targetUrl: "https://example.com/docs" }];

    await controller.boot({ ...defaultPreferences(), fetchRoutes });
    expect(buildNetwork).toHaveBeenCalledWith("", fetchRoutes);
    expect(bootOptions(createKernel).net).toEqual({
      kind: "net",
      backend: { kind: "wisp", servers: [], routes: { "docs.test": "https://example.com/docs" } },
    });
    expect(controller.getSnapshot()).toMatchObject({
      status: "running", network: { wispUrl: "", routeCount: 1 }, netStats: null,
    });
    await controller.forceStop();
  });

  it("publishes changed network stats every two seconds and stops polling on exit", async () => {
    vi.useFakeTimers();
    try {
      const fake = createFakeKernel();
      const stats = { rx: 12, tx: 34, tcpOpened: 1, udpOpened: 2, dns: 3 };
      const readStats = vi.fn(() => ({ net: stats }));
      const vm = { ...fake.kernel, stats: readStats };
      const offlineVm = { ...createFakeKernel().kernel, stats: readStats };
      const createKernel = vi.fn<KernelFactory>(async () => offlineVm as unknown as WorkerKernel)
        .mockResolvedValueOnce(vm as unknown as WorkerKernel);
      const controller = createKernelController({ ...baseDeps(vm), buildNetSpec, createKernel });

      await controller.boot({ ...defaultPreferences(), wispUrl: "wss://wisp.example.com/" });
      const before = controller.getSnapshot();
      expect(before.netStats).toEqual(stats);
      expect(readStats).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1999);
      expect(readStats).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(readStats).toHaveBeenCalledTimes(2);
      expect(controller.getSnapshot()).toBe(before);

      stats.rx = 56;
      stats.dns = 4;
      vi.advanceTimersByTime(2000);
      expect(controller.getSnapshot().netStats).toEqual(stats);
      expect(before.netStats).toMatchObject({ rx: 12, dns: 3 });

      fake.exitWith({ kind: "halt", code: 0, reason: "power off" });
      await fake.kernel.exited;
      expect(controller.getSnapshot()).toMatchObject({ status: "stopped", network: null, netStats: null });
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(2000);
      expect(readStats).toHaveBeenCalledTimes(3);

      await controller.boot(defaultPreferences());
      expect(controller.getSnapshot()).toMatchObject({ status: "running", netStats: null });
      expect(readStats).toHaveBeenCalledTimes(3);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["rejects", "resolves"])("releases the disk lock when cancelled createKernel %s", async (outcome) => {
    const fake = createFakeKernel();
    const cancelled = createFakeKernel();
    const { acquireDiskLock, release } = createFakeDiskLock();
    const createKernel = makeCreateKernel(fake).mockImplementationOnce(
      (options) =>
        new Promise<WorkerKernel>((resolve, reject) => {
          options.signal?.addEventListener("abort", () => {
            if (outcome === "resolves") resolve(kernelView(cancelled.kernel, options));
            else reject(new Error("aborted by the test"));
          });
        }),
    );
    const controller = createKernelController({ ...baseDeps(fake.kernel), createKernel, acquireDiskLock });

    const booting = controller.boot(defaultPreferences());
    await vi.waitFor(() => expect(createKernel).toHaveBeenCalledTimes(1));
    controller.cancelBoot();
    await booting;

    const state = controller.getSnapshot();
    expect(state.status).toBe("stopped");
    expect(state.detail).toMatch(/cancelled/i);
    expect(state.progress).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    if (outcome === "resolves") expect(cancelled.kernel.stop).toHaveBeenCalledTimes(1);

    await controller.boot(defaultPreferences());
    expect(controller.getSnapshot()).toMatchObject({
      status: "running",
      disks: [{ kind: "data", mode: "persistent", persistent: true }],
      notice: null,
    });
  });

  it("releases a disk lock that arrives after boot is cancelled", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const { acquireDiskLock, release } = createFakeDiskLock();
    const controller = createKernelController({ ...baseDeps(fake.kernel), createKernel, acquireDiskLock });
    acquireDiskLock.mockImplementationOnce(async () => {
      controller.cancelBoot();
      return acquireDiskLock();
    });

    await controller.boot(defaultPreferences());
    expect(controller.status).toBe("stopped");
    expect(createKernel).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);

    await controller.boot(defaultPreferences());
    expect(controller.getSnapshot()).toMatchObject({
      status: "running",
      disks: [{ kind: "data", mode: "persistent", persistent: true }],
      notice: null,
    });
  });
});

describe("KernelController console and shells", () => {
  it("keeps console history, drives PTY shells, syncs and force stops", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const downloadKwsparse = vi.fn(async (_parts: BlobPart[], blocks: number) => ({
      name: "kwdata.kwsparse.gz",
      blocks,
      bytes: 7,
    }));
    const controller = createKernelController({
      ...baseDeps(fake.kernel),
      createKernel,
      downloadKwsparse,
    });

    await expect(controller.openShell(80, 24)).rejects.toThrow(/Start the instance/);

    await controller.boot(defaultPreferences());

    // Console: buffered for late terminals, streamed to subscribers, typed through.
    const chunks: Uint8Array[] = [];
    const unsubscribe = controller.subscribeConsole((bytes) => chunks.push(bytes));
    fake.emitOutput(new Uint8Array([0x68, 0x69]));
    expect(controller.getConsoleHistory()).toEqual(new Uint8Array([0x68, 0x69]));
    expect(chunks).toHaveLength(1);
    unsubscribe();
    controller.writeConsole("ls\n");
    expect(fake.kernel.write).toHaveBeenCalledWith("ls\n");
    controller.resizeConsole(100, 30);
    expect(fake.kernel.resize).toHaveBeenCalledWith(100, 30);

    // Shells: the console is seat 1, so the first pty tab is "Shell 2".
    for (let index = 0; index < MAX_SHELLS; index += 1) {
      await controller.openShell(80, 24);
    }
    const shells = controller.getSnapshot().shells;
    expect(shells).toHaveLength(MAX_SHELLS);
    expect(shells[0]).toMatchObject({ title: "Shell 2", status: "open", pid: 1001, pts: 1 });
    expect(shells[1]).toMatchObject({ title: "Shell 3", pid: 1002, pts: 2 });
    expect(fake.kernel.spawn).toHaveBeenCalledWith(undefined, [], { cols: 80, rows: 24 });
    expect(fake.kernel.spawn).toHaveBeenCalledTimes(MAX_SHELLS);

    await expect(controller.openShell(80, 24)).rejects.toThrow(/At most 8/);
    expect(fake.kernel.spawn).toHaveBeenCalledTimes(MAX_SHELLS);

    // Shell input, resize and per-shell output buffer.
    const first = shells[0]!;
    await controller.writeShell(first.id, "echo hi\n");
    expect(fake.ptys[0]!.write).toHaveBeenCalledWith("echo hi\n");
    controller.resizeShell(first.id, 100, 30);
    expect(fake.ptys[0]!.resize).toHaveBeenCalledWith(100, 30);
    fake.ptys[0]!.emit(new Uint8Array([0x24, 0x20]));
    await vi.waitFor(() =>
      expect(controller.getShellHistory(first.id)).toEqual(new Uint8Array([0x24, 0x20])),
    );

    await controller.closeShell(first.id);
    expect(controller.getSnapshot().shells).toHaveLength(MAX_SHELLS - 1);

    // Sync and the running disk export.
    await expect(controller.sync()).resolves.toBe(true);
    const exported = await controller.exportRunningDataDisk();
    expect(fake.kernel.sync).toHaveBeenCalledTimes(2); // the manual one, then the export's
    expect(fake.kernel.exportDisk).toHaveBeenCalledWith(0);
    expect(downloadKwsparse).toHaveBeenCalledWith([], 3);
    expect(exported.blocks).toBe(3);

    // Force stop: one 3 s sync, then vm.stop(); the exit handler cleans up.
    await controller.forceStop();
    expect(fake.kernel.sync).toHaveBeenLastCalledWith({ timeout: 3000 });
    expect(fake.kernel.stop).toHaveBeenCalledTimes(1);
    const stopped = controller.getSnapshot();
    expect(stopped.status).toBe("stopped");
    expect(stopped.shells).toEqual([]);
    expect(stopped.exit).toMatchObject({ kind: "stopped", code: 0 });

    // A stopped instance refuses new shells and further syncs.
    await expect(controller.openShell(80, 24)).rejects.toThrow(/Start the instance/);
    await expect(controller.sync()).resolves.toBe(false);
  });

  it("reports an unexpected guest exit as an error state", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const controller = createKernelController({ ...baseDeps(fake.kernel), createKernel });

    await controller.boot(defaultPreferences());
    await controller.openShell(80, 24);
    expect(controller.getSnapshot().shells).toHaveLength(1);

    fake.exitWith({ kind: "trap", code: 254, reason: "unreachable executed" });
    await vi.waitFor(() => expect(controller.status).toBe("error"));

    const state = controller.getSnapshot();
    expect(state.status).toBe("error");
    expect(state.detail).toContain("unreachable executed");
    expect(state.shells).toEqual([]);
    expect(state.exit).toMatchObject({ kind: "trap", code: 254 });
  });

  it("reports a guest poweroff as stopped", async () => {
    const fake = createFakeKernel();
    const createKernel = makeCreateKernel(fake);
    const controller = createKernelController({ ...baseDeps(fake.kernel), createKernel });

    await controller.boot(defaultPreferences());

    // The guest's own poweroff/halt: exited settles while the host did not stop it.
    fake.exitWith({ kind: "halt", code: 0, reason: "power off" });
    await vi.waitFor(() => expect(controller.status).toBe("stopped"));
    expect(controller.getSnapshot().detail).toMatch(/powered off/i);
  });
});
