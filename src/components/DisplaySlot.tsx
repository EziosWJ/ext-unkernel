// V2 reserved graphics container (spec 5.5). V1 registers NoopDisplayAdapter,
// whose enabled flag is false, so this slot renders nothing and the terminal
// keeps the whole workspace. A future adapter mounts /dev/fb0, virgl or wland
// here without touching the kernel controller or the terminal code.
import { useEffect, useRef } from "react";
import type { KernelHandle } from "unkernel/web";
import { useI18n } from "../i18n/I18nContext";
import type { DisplayAdapter } from "../runtime/displayAdapter";

export interface DisplaySlotProps {
  adapter: DisplayAdapter;
  /** The live kernel handle when a display adapter needs to attach. */
  vm: KernelHandle | null;
}

export default function DisplaySlot({ adapter, vm }: DisplaySlotProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!adapter.enabled || !vm || !container) return undefined;
    return adapter.attach(vm, container);
  }, [adapter, vm]);

  if (!adapter.enabled) return null;

  return <div className="display-slot" ref={containerRef} aria-label={t("terminal.displayAria")} />;
}
