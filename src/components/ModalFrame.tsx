// Shared chrome for the three Task 5 dialogs: backdrop, titled head, scrollable
// body and an optional footer. Escape and focus-return stay in App; this frame
// only stops backdrop clicks from leaking into the app behind it.
import type { ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";

export type ModalSize = "md" | "lg" | "xl";

export interface ModalFrameProps {
  /** Unique id so aria-labelledby points at this dialog's own title. */
  id: string;
  title: string;
  subtitle?: string;
  size?: ModalSize;
  children: ReactNode;
  footer?: ReactNode;
  onClose(): void;
}

export default function ModalFrame({
  id,
  title,
  subtitle,
  size = "md",
  children,
  footer,
  onClose,
}: ModalFrameProps) {
  const { t } = useI18n();
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div className="modal-title-group">
            <h2 className="modal-title" id={id}>
              {title}
            </h2>
            {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label={t("common.closeDialog")}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
