// Resizable split-screen side panel (<760px becomes a slide-over drawer).
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import { CloseIcon } from "./Icons";

export interface SidePanelProps {
  title: string;
  width: number;
  overlay: boolean;
  minWidth?: number;
  maxWidth: number;
  headerActions?: ReactNode;
  onResize(width: number): void;
  onClose(): void;
  children: ReactNode;
}

export default function SidePanel({
  title,
  width,
  overlay,
  minWidth = 260,
  maxWidth,
  headerActions,
  onResize,
  onClose,
  children,
}: SidePanelProps) {
  const { t } = useI18n();
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);
  const clampedWidth = Math.max(minWidth, Math.min(maxWidth, width));

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (overlay || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragState.current = { startX: event.clientX, startWidth: clampedWidth };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragState.current) return;
    const delta = event.clientX - dragState.current.startX;
    const next = Math.max(minWidth, Math.min(maxWidth, Math.round(dragState.current.startWidth + delta)));
    onResize(next);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragState.current) return;
    dragState.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (overlay) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onResize(Math.max(minWidth, clampedWidth - 16));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onResize(Math.min(maxWidth, clampedWidth + 16));
    }
  };

  const panel = (
    <aside
      className={`side-panel${overlay ? " is-overlay" : ""}`}
      style={overlay ? undefined : { width: `${clampedWidth}px` }}
      aria-label={title}
    >
      <div className="side-panel-head">
        <h2 className="side-panel-title">{title}</h2>
        <div className="side-panel-actions">
          {headerActions}
          <button
            type="button"
            className="btn-icon-quiet"
            aria-label={t("sidepanel.collapse")}
            title={t("sidepanel.collapse")}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      </div>
      <div className="side-panel-body">{children}</div>
      {!overlay ? (
        <div
          className="side-panel-resizer"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={t("sidepanel.resizeAria")}
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={clampedWidth}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
        />
      ) : null}
    </aside>
  );

  if (!overlay) return panel;

  return (
    <div className="side-panel-layer">
      <div className="side-panel-backdrop" onClick={onClose} aria-hidden="true" />
      {panel}
    </div>
  );
}
