// Tab strip for the terminal workspace (spec 3.1 / 5.2): the console is always
// present and cannot be closed; PTY shells are closable; "+" opens another
// shell until MAX_SHELLS is reached. Selection lives in the kernel controller.
import { MAX_SHELLS } from "../runtime/kernelController";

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
}

export default function TerminalTabs({
  tabs,
  activeTab,
  canOpenShell,
  onSelect,
  onClose,
  onNewShell,
}: TerminalTabsProps) {
  const shellCount = tabs.filter((tab) => tab.kind === "shell").length;

  return (
    <div className="terminal-tabs" role="tablist" aria-label="Terminal tabs">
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
                  ? "Kernel console (cannot be closed)"
                  : `PTY shell ${tab.label.replace(/^Shell /, "")}`
              }
              onClick={() => onSelect(tab.id)}
            >
              <span className="tab-mark" aria-hidden="true" />
              <span className="tab-label-text">{tab.label}</span>
              {tab.status === "opening" ? (
                <span className="tab-spinner" role="img" aria-label="opening" />
              ) : null}
            </button>
            {tab.kind === "shell" ? (
              <button
                type="button"
                className="tab-close"
                aria-label={`Close ${tab.label}`}
                title={`Close ${tab.label} (SIGHUP)`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.id);
                }}
              >
                ×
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
        aria-label="New shell"
        title={
          canOpenShell
            ? `Open a new PTY shell (up to ${MAX_SHELLS})`
            : `Shell limit reached (${MAX_SHELLS}) or the VM is not running.`
        }
      >
        +
      </button>
      {shellCount >= MAX_SHELLS ? (
        <span className="tag tag-warn" title={`At most ${MAX_SHELLS} shells can be open at once.`}>
          shell limit
        </span>
      ) : null}
    </div>
  );
}
