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
  });

  it("uses Web Locks when the lock is granted", async () => {
    const request = vi.fn(
      (_name: string, _options: { ifAvailable: boolean }, callback: (lock: unknown) => unknown) =>
        Promise.resolve(callback({ name: "kwdisk:kwdata" })),
    );
    vi.stubGlobal("navigator", { locks: { request } });

    const lock = await acquireDiskLock();

    expect(lock).toEqual({ held: true, how: "Web Locks" });
    expect(request).toHaveBeenCalledWith("kwdisk:kwdata", { ifAvailable: true }, expect.any(Function));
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
  });

  it("uses a BroadcastChannel probe when Web Locks is unavailable", async () => {
    class FakeBroadcastChannel {
      onmessage: ((event: { data?: { type?: string } }) => void) | null = null;
      closed = false;
      constructor(readonly name: string) {}
      postMessage(_data: unknown): void {
        // Nobody answers the probe: this tab takes the lock.
      }
      close(): void {
        this.closed = true;
      }
    }
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const lock = await acquireDiskLock();

    expect(lock).toEqual({ held: true, how: "BroadcastChannel" });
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
