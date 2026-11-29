// Fixed 26px interactive bottom status bar.
import { useI18n } from "../i18n/I18nContext";
import type { UiLanguage } from "../i18n/language";
import type { NetStatsSnapshot } from "../runtime/kernelController";
import { AlertTriangleIcon, LanguagesIcon } from "./Icons";
import type { SettingsTab } from "./SettingsDialog";

export interface StatusBarProps {
  memoryText: string;
  networkText: string;
  netStats: NetStatsSnapshot | null;
  diskText: string;
  diskTone: "good" | "warn" | "neutral";
  statusHint: string;
  statusHintTitle: string;
  showCloseWarning: boolean;
  language: UiLanguage;
  onOpenSettings(tab: SettingsTab): void;
  onToggleStorage(): void;
  onToggleLanguage(): void;
}

export default function StatusBar({
  memoryText,
  networkText,
  netStats,
  diskText,
  diskTone,
  statusHint,
  statusHintTitle,
  showCloseWarning,
  language,
  onOpenSettings,
  onToggleStorage,
  onToggleLanguage,
}: StatusBarProps) {
  const { t } = useI18n();

  return (
    <footer className="statusbar">
      <div className="statusbar-left">
        <button
          type="button"
          className="statusbar-btn"
          title={t("statusbar.modeClickTitle")}
          onClick={() => onOpenSettings("diagnostics")}
        >
          <span className="statusbar-value">{t("statusbar.modeShort")}</span>
        </button>

        <button
          type="button"
          className="statusbar-btn"
          title={t("statusbar.memoryClickTitle")}
          onClick={() => onOpenSettings("general")}
        >
          <span className="statusbar-key">{t("app.statusbarMemory")}:</span>
          <span className="statusbar-value">{memoryText}</span>
        </button>

        <button
          type="button"
          className="statusbar-btn"
          title={t("statusbar.networkClickTitle")}
          onClick={() => onOpenSettings("network")}
        >
          <span className="statusbar-key">{t("app.statusbarNetwork")}:</span>
          <span className="statusbar-value">{networkText}</span>
          {netStats ? (
            <span
              className="statusbar-net-stats"
              title={t("app.networkStatsTitle", {
                tcp: netStats.tcpOpened,
                udp: netStats.udpOpened,
                dns: netStats.dns,
              })}
            >
              ↓{netStats.rx} ↑{netStats.tx}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          className="statusbar-btn"
          title={t("statusbar.diskClickTitle")}
          onClick={onToggleStorage}
        >
          <span className={`statusbar-dot is-${diskTone}`} aria-hidden="true" />
          <span className="statusbar-key">{t("app.statusbarDisk")}:</span>
          <span className="statusbar-value">{diskText}</span>
        </button>
      </div>

      <div className="statusbar-right">
        <span
          className={`statusbar-hint${showCloseWarning ? " is-warn" : ""}`}
          title={statusHintTitle}
        >
          {showCloseWarning ? <AlertTriangleIcon size={12} /> : null}
          <span>{statusHint}</span>
        </span>

        <button
          type="button"
          className="statusbar-btn statusbar-lang"
          title={t("statusbar.toggleLangTitle")}
          onClick={onToggleLanguage}
        >
          <LanguagesIcon size={13} />
          <span>{language === "zh-CN" ? "中文" : "EN"}</span>
        </button>
      </div>
    </footer>
  );
}
