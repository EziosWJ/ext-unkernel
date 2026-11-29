// Shared modal frame: backdrop, titled head, optional header actions,
// scrollable body and an optional footer.
import type { ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import { CloseIcon } from "./Icons";

export type ModalSize = "md" | "lg" | "xl";

export interface ModalFrameProps {
  /** Unique id so aria-labelledby points at this dialog's own title. */
  id: string;
  title: string;
  subtitle?: string;
  size?: ModalSize;
  className?: string;
  headerActions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose(): void;
}

export default function ModalFrame({
  id,
  title,
  subtitle,
  size = "md",
  className,
  headerActions,
  children,
  footer,
  onClose,
}: ModalFrameProps) {
  const { t } = useI18n();
  const modalClass = className ? `modal modal-${size} ${className}` : `modal modal-${size}`;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={modalClass}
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
          <div className="modal-head-actions">
            {headerActions}
            <button
              type="button"
              className="modal-close"
              aria-label={t("common.closeDialog")}
              onClick={onClose}
            >
              <CloseIcon size={15} />
            </button>
          </div>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
