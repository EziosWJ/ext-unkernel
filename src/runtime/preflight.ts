// Pre-boot environment diagnostics (spec 2.1 / 3.2 preflight).
// checkSupport() answers whether the engine can boot the default kernel at all;
// the rest is context for the diagnostics panel (worker mode, storage, SMP).
import { checkSupport, webCpuBlocker, type SupportReport } from "unkernel/web";

export interface PreflightDiagnostics {
  /** WebAssembly / BigInt / JSPI report from the SDK. */
  support: SupportReport;
  /** COOP/COEP: required for shared memory and multi-core SMP. */
  crossOriginIsolated: boolean;
  isSecureContext: boolean;
  hasIndexedDB: boolean;
  /** Why a worker kernel cannot start CPU threads here, or undefined if it can. */
  smpBlocker: string | undefined;
  hardwareConcurrency: number;
  userAgent: string;
}

interface PreflightScope {
  crossOriginIsolated?: boolean;
  isSecureContext?: boolean;
  indexedDB?: IDBFactory;
  navigator?: Navigator;
}

/** Run the SDK support check and collect browser-side diagnostics in one object. */
export async function runPreflight(): Promise<PreflightDiagnostics> {
  const support = await checkSupport();
  const scope = globalThis as unknown as PreflightScope;
  return {
    support,
    crossOriginIsolated: scope.crossOriginIsolated === true,
    isSecureContext: scope.isSecureContext === true,
    hasIndexedDB: typeof scope.indexedDB !== "undefined",
    smpBlocker: webCpuBlocker({ worker: true }),
    hardwareConcurrency: scope.navigator?.hardwareConcurrency ?? 0,
    userAgent: scope.navigator?.userAgent ?? "",
  };
}
