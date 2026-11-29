// Fixed 48px vertical icon rail on the left edge of the workbench.
import { useI18n } from "../i18n/I18nContext";
import { FolderIcon, GlobeIcon, HardDriveIcon, SettingsIcon } from "./Icons";

export type SidePanelKind = "files" | "ports" | "storage";

export interface ActivityBarProps {
  activePanel: SidePanelKind | null;
  settingsOpen: boolean;
  onTogglePanel(panel: SidePanelKind): void;
  onOpenSettings(): void;
}

export default function ActivityBar({
  activePanel,
  settingsOpen,
  onTogglePanel,
  onOpenSettings,
}: ActivityBarProps) {
  const { t } = useI18n();

  const items: { id: SidePanelKind; label: string; title: string; icon: typeof FolderIcon }[] = [
    {
      id: "files",
      label: t("rail.files"),
      title: t("topbar.filesTitleRunning"),
      icon: FolderIcon,
    },
    {
      id: "ports",
      label: t("rail.ports"),
      title: t("topbar.portsTitleRunning"),
      icon: GlobeIcon,
    },
    {
      id: "storage",
      label: t("rail.storage"),
      title: t("topbar.storageTitle"),
      icon: HardDriveIcon,
    },
  ];

  return (
    <aside className="activity-bar" aria-label={t("rail.aria")}>
      <div className="activity-group">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activePanel === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`activity-btn${active ? " is-active" : ""}`}
              aria-label={item.label}
              aria-pressed={active}
              title={item.title}
              onClick={() => onTogglePanel(item.id)}
            >
              <Icon size={18} />
            </button>
          );
        })}
      </div>

      <div className="activity-group activity-bottom">
        <button
          type="button"
          className={`activity-btn${settingsOpen ? " is-active" : ""}`}
          aria-label={t("rail.settings")}
          aria-pressed={settingsOpen}
          title={t("topbar.settingsTitle")}
          onClick={onOpenSettings}
        >
          <SettingsIcon size={18} />
        </button>
      </div>
    </aside>
  );
}
