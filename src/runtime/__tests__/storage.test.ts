import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireDiskLock, storageState } from "../storage";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("acquireDiskLock", () => {
  it("falls back to an unlocked in-memory mode when Web Locks and BroadcastChannel are absent", async () => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("BroadcastChannel", undefined);

    const lock = await acquireDiskLock();

    expect(lock.held).toBe(true);
    expect(lock.how).toBe("none (no Web Locks or BroadcastChannel)");
    expect(lock.release).toEqual(expect.any(Function));
    lock.release!();
    lock.release!();
  });

  it("holds a Web Lock until release, which can be called twice", async () => {
    const released = vi.fn();
    const request = vi.fn(
      (_name: string, _options: { ifAvailable: boolean }, callback: (lock: unknown) => unknown) =>
        Promise.resolve(callback({ name: "kwdisk:kwdata" })).then(released),
    );
    vi.stubGlobal("navigator", { locks: { request } });

    const lock = await acquireDiskLock();

    expect(lock).toEqual({ held: true, how: "Web Locks", release: expect.any(Function) });
    expect(request).toHaveBeenCalledWith("kwdisk:kwdata", { ifAvailable: true }, expect.any(Function));
    expect(released).not.toHaveBeenCalled();

    lock.release!();
    await request.mock.results[0]!.value;
    lock.release!();
    expect(released).toHaveBeenCalledTimes(1);
  });

  it("reports contention when Web Locks returns no lock", async () => {
    const request = vi.fn(
      (_name: string, _options: { ifAvailable: boolean }, callback: (lock: unknown) => unknown) =>
        Promise.resolve(callback(null)),
    );
    vi.stubGlobal("navigator", { locks: { request } });

    const lock = await acquireDiskLock();

    expect(lock).toEqual({ held: false, how: "Web Locks" });
  });

  it("falls back to the no-lock path when Web Locks rejects", async () => {
    const request = vi.fn(() => Promise.reject(new Error("locks unavailable")));
    vi.stubGlobal("navigator", { locks: { request } });
    vi.stubGlobal("BroadcastChannel", undefined);

    const lock = await acquireDiskLock();

    expect(lock.held).toBe(true);
    expect(lock.how).toBe("none (no Web Locks or BroadcastChannel)");
    expect(lock.why).toBeInstanceOf(Error);
    expect(lock.release).toEqual(expect.any(Function));
  });

  it("answers BroadcastChannel probes until release closes the channel once", async () => {
    let channel!: FakeBroadcastChannel;
    class FakeBroadcastChannel {
      onmessage: ((event: { data?: { type?: string } }) => void) | null = null;
      constructor() {
        channel = this;
      }
      postMessage = vi.fn();
      close = vi.fn();
    }
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const lock = await acquireDiskLock();

    expect(lock).toEqual({ held: true, how: "BroadcastChannel", release: expect.any(Function) });
    const probe = { data: { type: "probe" } };
    channel.onmessage?.(probe);
    expect(channel.postMessage.mock.calls).toEqual([[{ type: "probe" }], [{ type: "held" }]]);

    lock.release!();
    lock.release!();
    channel.onmessage?.(probe);
    expect(channel.close).toHaveBeenCalledTimes(1);
    expect(channel.postMessage).toHaveBeenCalledTimes(2);
  });

  it("reports contention when another tab answers the BroadcastChannel probe", async () => {
    class FakeBroadcastChannel {
      onmessage: ((event: { data?: { type?: string } }) => void) | null = null;
      closed = false;
      constructor(readonly name: string) {}
      postMessage(data: unknown): void {
        if ((data as { type?: string } | null)?.type === "probe") {
          queueMicrotask(() => this.onmessage?.({ data: { type: "held" } }));
        }
      }
      close(): void {
        this.closed = true;
      }
    }
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const lock = await acquireDiskLock();

    expect(lock).toEqual({ held: false, how: "BroadcastChannel" });
  });
});

describe("storageState", () => {
  it("returns an empty object when navigator.storage is missing", async () => {
    vi.stubGlobal("navigator", {});
    expect(await storageState()).toEqual({});
  });

  it("reads persisted, usage and quota", async () => {
    vi.stubGlobal("navigator", {
      storage: {
        persisted: vi.fn(async () => true),
        estimate: vi.fn(async () => ({ usage: 1234, quota: 98765 })),
      },
    });

    expect(await storageState()).toEqual({ persisted: true, usage: 1234, quota: 98765 });
  });

  it("asks for persistence when requested", async () => {
    const persisted = vi.fn(async () => false);
    const persist = vi.fn(async () => true);
    vi.stubGlobal("navigator", {
      storage: { persisted, persist, estimate: async () => ({ usage: 1, quota: 2 }) },
    });

    expect(await storageState({ ask: true })).toEqual({ persisted: true, usage: 1, quota: 2 });
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("swallows storage API failures and reports what is available", async () => {
    vi.stubGlobal("navigator", {
      storage: {
        persisted: async () => {
          throw new Error("private mode");
        },
        estimate: async () => {
          throw new Error("estimate denied");
        },
        persist: async () => {
          throw new Error("persist denied");
        },
      },
    });

    expect(await storageState()).toEqual({});
    expect(await storageState({ ask: true })).toEqual({});
  });
});
