// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Adapted from pithings/unkernel `web/src/data.ts` (MIT) for ext-unkernel:
// SDK imports replace ./sdk.ts, browser globals are guarded so the module can
// be imported under Node, and stop-state import/export/reset helpers open the
// data disk from the kernel bundle's own unkernel.datadisk template.
// The data disk is the ext4 file system labelled kwdata the guest mounts at
// /data; the SDK keeps it in IndexedDB (openDataDisk()). This module owns the
// browser side: the one-tab-at-a-time lock, storage persistence and quota, and
// export, import and reset.
import {
  DATA_DISK_NAME,
  bundledBoot,
  gzipBlob,
  importDataDisk,
  loadKernelModule,
  openDataDisk,
  resetDataDisk,
  type CowDisk,
} from "unkernel/web";
import { t } from "../i18n/translate";

function defaultKernelUrl(): URL | string {
  return typeof location !== "undefined" && location?.href
    ? new URL("./assets/unkernel.wasm.gz", location.href)
    : "./assets/unkernel.wasm.gz";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface DiskLock {
  held: boolean;
  how: string;
  why?: unknown;
  release?: () => void;
}

type LockManagerLike = {
  request(
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>;
};

type StorageManagerLike = {
  persisted?(): Promise<boolean>;
  persist?(): Promise<boolean>;
  estimate?(): Promise<{ usage?: number; quota?: number }>;
};

type NavigatorLike = {
  locks?: LockManagerLike;
  storage?: StorageManagerLike;
};

function getNavigator(): NavigatorLike | undefined {
  return (globalThis as { navigator?: NavigatorLike }).navigator;
}

/**
 * Hold the disk until release() or page close, if no other tab holds it:
 * navigator.locks (secure contexts), else a BroadcastChannel probe (plain
 * http LAN pages are not a secure context; two tabs opened in the same
 * instant may both win there).
 */
export function acquireDiskLock(name = DATA_DISK_NAME): Promise<DiskLock> {
  const key = `kwdisk:${name}`;
  const locks = getNavigator()?.locks;
  if (locks?.request) {
    return new Promise((resolve) => {
      locks
        .request(key, { ifAvailable: true }, (lock) => {
          if (!lock) {
            resolve({ held: false, how: "Web Locks" });
            return;
          }
          return new Promise<void>((finish) => {
            let released = false;
            const release = () => {
              if (released) return;
              released = true;
              finish();
            };
            resolve({ held: true, how: "Web Locks", release });
          });
        })
        .catch((e: unknown) => resolve(probeLock(key, e)));
    });
  }
  return probeLock(key);
}

async function probeLock(key: string, why?: unknown): Promise<DiskLock> {
  if (typeof BroadcastChannel !== "function") {
    return { held: true, how: "none (no Web Locks or BroadcastChannel)", why, release: () => {} };
  }
  const channel = new BroadcastChannel(key);
  let held = false;
  let taken = false;
  channel.onmessage = (event: MessageEvent) => {
    if (event.data?.type === "held") taken = true;
    else if (event.data?.type === "probe" && held) channel.postMessage({ type: "held" });
  };
  channel.postMessage({ type: "probe" });
  await sleep(300);
  if (taken) {
    channel.close();
    return { held: false, how: "BroadcastChannel" };
  }
  held = true;
  const release = () => {
    if (!held) return;
    held = false;
    channel.close();
  };
  return { held: true, how: "BroadcastChannel", release };
}

export interface StorageState {
  persisted?: boolean;
  usage?: number;
  quota?: number;
}

/** navigator.storage: persistence (asked for with `ask`), usage and quota; fields undefined where unsupported. */
export async function storageState({ ask = false }: { ask?: boolean } = {}): Promise<StorageState> {
  const manager = getNavigator()?.storage;
  const out: StorageState = {};
  try {
    if (ask && manager?.persist) out.persisted = await manager.persist();
    else if (manager?.persisted) out.persisted = await manager.persisted();
  } catch {
    // Persistence status unavailable (private mode or a denied request).
  }
  try {
    if (manager?.estimate) {
      const estimate = await manager.estimate();
      out.usage = estimate.usage;
      out.quota = estimate.quota;
    }
  } catch {
    // Quota estimate unavailable.
  }
  return out;
}

export interface KwsparseDownload {
  name: string;
  blocks: number;
  bytes: number;
}

/**
 * Download kwsparse parts (CowDisk.exportParts(), here or from the kernel
 * worker) as a .kwsparse.gz file.
 */
export async function downloadKwsparse(parts: BlobPart[], blocks: number): Promise<KwsparseDownload> {
  if (typeof document === "undefined") {
    throw new Error(t("errors.storage.noDocument"));
  }
  const blob = await gzipBlob(parts);
  const name = `kwdata-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.kwsparse.gz`;
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = name;
  if (document.body) document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 60000);
  return { name, blocks, bytes: blob.size };
}

/** Stop a running disk's saves (and wait for one in flight) before its store is replaced. */
export async function detachDataDisk(disk: CowDisk | null | undefined): Promise<void> {
  if (!disk) return;
  disk.detach();
  await disk.saving?.catch(() => {});
  await disk.store?.close?.();
}

/** The bundled template: the kernel module's unkernel.datadisk custom section. */
async function loadDataDiskTemplate(kernelUrl: URL | string): Promise<Uint8Array> {
  const module = await loadKernelModule(kernelUrl);
  const template = bundledBoot(module).datadisk;
  if (!template) {
    throw new Error(t("errors.storage.noTemplate"));
  }
  return template;
}

/**
 * Export the persistent data disk as a .kwsparse.gz download. The instance
 * must be stopped (no running kernel owns the store) and no other tab may
 * hold the disk lock.
 */
export async function exportStoppedDataDisk(kernelUrl: URL | string = defaultKernelUrl()): Promise<KwsparseDownload> {
  const template = await loadDataDiskTemplate(kernelUrl);
  let disk: CowDisk;
  try {
    disk = await openDataDisk({ template });
  } catch (error) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    throw new Error(t("errors.storage.exportOpen", { detail }));
  }
  try {
    if (!disk.persistent) {
      throw new Error(
        t("errors.storage.notPersistent", { notice: disk.notice ?? "IndexedDB unavailable" }),
      );
    }
    const { parts, blocks } = await disk.exportParts();
    return await downloadKwsparse(parts, blocks);
  } finally {
    await detachDataDisk(disk);
  }
}

export type DataDiskImportInput = File | Blob | Uint8Array | ArrayBuffer;

/**
 * Replace the persisted data disk with a previously exported .kwsparse.gz
 * (or raw .kwsparse). Only while the instance is stopped.
 */
export async function importDataDiskFile(
  fileOrBytes: DataDiskImportInput,
): Promise<{ size: number; blocks: number }> {
  let bytes: Uint8Array | ArrayBuffer;
  if (fileOrBytes instanceof Uint8Array) {
    bytes = fileOrBytes;
  } else if (fileOrBytes instanceof ArrayBuffer) {
    bytes = fileOrBytes;
  } else if (typeof Blob !== "undefined" && fileOrBytes instanceof Blob) {
    bytes = await fileOrBytes.arrayBuffer();
  } else {
    throw new TypeError(t("errors.storage.badImportInput"));
  }
  return importDataDisk(bytes);
}

/** Forget the persisted data disk; the next boot starts again from the template. */
export async function resetStoredDataDisk(): Promise<void> {
  await resetDataDisk();
}
