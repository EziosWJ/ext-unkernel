// Dropdown menu for running VM lifecycle actions: safe poweroff, restart, and force stop.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../i18n/I18nContext";
import { ChevronDownIcon, PowerIcon, RotateCcwIcon, ZapIcon } from "./Icons";

export interface PowerMenuProps {
  onPoweroff(): void;
  onRestart(): void;
  onForceStop(): void;
}

export default function PowerMenu({ onPoweroff, onRestart, onForceStop }: PowerMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    firstItem?.focus();
  }, [open]);

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const invoke = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="power-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-sm power-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="power-menu-list"
        onClick={() => setOpen((current) => !current)}
      >
        <PowerIcon size={14} />
        <span>{t("power.menuButton")}</span>
        <ChevronDownIcon size={13} />
      </button>

      {open ? (
        <div
          id="power-menu-list"
          ref={menuRef}
          className="power-menu-dropdown"
          role="menu"
          aria-label={t("power.menuAria")}
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            className="power-menu-item"
            role="menuitem"
            onClick={() => invoke(onPoweroff)}
          >
            <PowerIcon size={15} className="power-menu-icon" />
            <span className="power-menu-copy">
              <span className="power-menu-label">{t("power.poweroff")}</span>
              <span className="power-menu-desc">{t("power.poweroffDesc")}</span>
            </span>
          </button>

          <button
            type="button"
            className="power-menu-item"
            role="menuitem"
            onClick={() => invoke(onRestart)}
          >
            <RotateCcwIcon size={15} className="power-menu-icon" />
            <span className="power-menu-copy">
              <span className="power-menu-label">{t("power.restart")}</span>
              <span className="power-menu-desc">{t("power.restartDesc")}</span>
            </span>
          </button>

          <div className="power-menu-divider" role="separator" />

          <button
            type="button"
            className="power-menu-item is-danger"
            role="menuitem"
            onClick={() => invoke(onForceStop)}
          >
            <ZapIcon size={15} className="power-menu-icon" />
            <span className="power-menu-copy">
              <span className="power-menu-label">{t("power.forceStop")}</span>
              <span className="power-menu-desc">{t("power.forceStopDesc")}</span>
            </span>
          </button>

          <p className="power-menu-hint">{t("power.closeWindowHint")}</p>
        </div>
      ) : null}
    </div>
  );
}
