import { Monitor, Sun, Moon, Globe, Palette } from "lucide-react";
import { useTranslation } from "react-i18next";
import { usePreferences } from "@/services/Workspace.service";
import type { T } from "@/models/Workspace.model";

export default function Appearance({ t }: { t: T }) {
  const { i18n } = useTranslation();
  const { theme, setTheme } = usePreferences();
  return (
    <section className="space-y-3">
      <h2>{t("界面偏好", "Appearance")}</h2>
      <div className="border rounded-xl divide-y px-4 sm:px-5">
        <label className="flex items-center justify-between gap-3 py-4">
          <span className="row">
            <Globe className="text-muted" />
            {t("语言", "Language")}
          </span>
          <select
            value={i18n.language}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
            className="text-[13px]"
          >
            <option value="zh">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <span className="row">
            <Palette className="text-muted" />
            {t("主题", "Theme")}
          </span>
          <div
            role="group"
            aria-label={t("主题", "Theme")}
            className="row !gap-1 rounded-lg bg-tone p-1 text-[13px]"
          >
            {(
              [
                ["system", Monitor, t("跟随系统", "System")],
                ["light", Sun, t("浅色", "Light")],
                ["dark", Moon, t("深色", "Dark")],
              ] as const
            ).map(([value, Icon, name]) => (
              <button
                key={value}
                aria-pressed={theme === value}
                className="flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 sm:px-3 text-muted aria-pressed:text-ink aria-pressed:bg-paper aria-pressed:shadow-sm"
                onClick={() => setTheme(value)}
              >
                <Icon />
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
