// Compact 34px tab strip for the terminal workspace: Console is permanent,
// PTY shells are closable, "+" opens another shell up to MAX_SHELLS.
import type { ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import { MAX_SHELLS } from "../runtime/kernelController";
import { CloseIcon, PlusIcon, TerminalIcon } from "./Icons";

export interface TerminalTabInfo {
  id: string;
  kind: "console" | "shell";
  label: string;
  /** Shell lifecycle, shown as a small spinner while the pty opens. */
  status?: "opening" | "open" | "closed";
}

export interface TerminalTabsProps {
  tabs: readonly TerminalTabInfo[];
  activeTab: string;
  /** Running and below MAX_SHELLS. */
  canOpenShell: boolean;
  onSelect(id: string): void;
  onClose(id: string): void;
  onNewShell(): void;
  actions?: ReactNode;
}

export default function TerminalTabs({
  tabs,
  activeTab,
  canOpenShell,
  onSelect,
  onClose,
  onNewShell,
  actions,
}: TerminalTabsProps) {
  const { t } = useI18n();
  const shellCount = tabs.filter((tab) => tab.kind === "shell").length;

  return (
    <div className="terminal-tab-bar">
      <div className="terminal-tabs" role="tablist" aria-label={t("terminal.tabsAria")}>
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <div key={tab.id} className={`tab${active ? " is-active" : ""}`}>
              <button
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={active}
                aria-controls={`pane-${tab.id}`}
                className="tab-label"
                title={
                  tab.kind === "console"
                    ? t("terminal.consoleTitle")
                    : t("terminal.ptyTitle", { label: tab.label })
                }
                onClick={() => onSelect(tab.id)}
              >
                <TerminalIcon size={12} className="tab-icon" />
                <span className="tab-label-text">{tab.label}</span>
                {tab.status === "opening" ? (
                  <span
                    className="tab-spinner"
                    role="img"
                    aria-label={t("terminal.opening")}
                  />
                ) : null}
              </button>
              {tab.kind === "shell" ? (
                <button
                  type="button"
                  className="tab-close"
                  aria-label={t("terminal.closeTab", { label: tab.label })}
                  title={t("terminal.closeTabTitle", { label: tab.label })}
                  onClick={(event) => {
                    event.stopPropagation();
                    onClose(tab.id);
                  }}
                >
                  <CloseIcon size={12} />
                </button>
              ) : null}
            </div>
          );
        })}
        <button
          type="button"
          className="tab-new"
          onClick={onNewShell}
          disabled={!canOpenShell}
          aria-label={t("terminal.newShellAria")}
          title={
            canOpenShell
              ? t("terminal.newShellTitle", { max: MAX_SHELLS })
              : t("terminal.newShellLimitTitle", { max: MAX_SHELLS })
          }
        >
          <PlusIcon size={14} />
        </button>
        {shellCount >= MAX_SHELLS ? (
          <span
            className="tag tag-warn"
            title={t("terminal.shellLimitTitle", { max: MAX_SHELLS })}
          >
            {t("terminal.shellLimit")}
          </span>
        ) : null}
      </div>
      {actions}
    </div>
  );
}
