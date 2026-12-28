import type { Session, T } from "@/models/Workspace.model";
import ProviderLogo from "../ProviderLogo";
import { ChevronRight, FolderGit2 } from "lucide-react";
export default function SavedAccounts({
  accounts,
  owner,
  t,
  busy,
  onSwitch,
}: {
  accounts: Session["accounts"];
  owner?: string;
  t: T;
  busy: boolean;
  onSwitch: (key: string) => void;
}) {
  const others = accounts?.filter((item) => item.key !== owner);
  if (!others?.length) return null;
  return (
    <section className="space-y-2">
      <h3 className="hint px-2">
        {owner ? t("切换至", "Switch to") : t("最近使用", "Recent workspaces")}
      </h3>
      <div
        className={
          owner ? "" : "rounded-xl border divide-y overflow-y-auto max-h-64"
        }
      >
        {others.map(({ account, key }) => {
          const local = account.provider === "Local";
          return (
            <button
              className="flex gap-3 w-full items-center px-3 py-2.5 text-left hover:bg-tone focus-visible:-outline-offset-2"
              key={key}
              disabled={busy}
              onClick={() => onSwitch(key)}
            >
              <span className="shrink-0 grid place-items-center size-9 rounded-lg bg-tone">
                {local ? (
                  <FolderGit2 />
                ) : (
                  <ProviderLogo gh={account.provider === "GitHub"} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {local ? "" : "@"}
                  {account.login}
                </span>
                <span className="block hint truncate">
                  {local ? t("本地文件夹", "Local folder") : account.host}
                </span>
              </span>
              <ChevronRight className="text-muted" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
