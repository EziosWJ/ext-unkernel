// V2 seam for /dev/fb0, evdev, WebGL (virgl) and Vulkan (spec 5.5).
// V1 registers the no-op adapter; a future adapter only implements this
// interface and mounts into DisplaySlot, without touching the kernel controller.
import type { CreateKernelOptions, KernelHandle } from "unkernel/web";

export type DisplayBootOptions = Partial<Pick<CreateKernelOptions, "display" | "sound" | "gl" | "gpu" | "vk">>;

export interface DisplayAdapter {
  readonly enabled: boolean;
  /** Extra createKernel options (merged into the baseline boot options). */
  bootOptions(): DisplayBootOptions;
  /** Mount the guest's display into `container`; returns a detach function. */
  attach(vm: KernelHandle, container: HTMLElement): () => void;
}

/** The V1 adapter: no display device, nothing to attach. */
export const NoopDisplayAdapter: DisplayAdapter = Object.freeze({
  enabled: false,
  bootOptions: (): DisplayBootOptions => ({}),
  attach: (): (() => void) => () => {},
});
