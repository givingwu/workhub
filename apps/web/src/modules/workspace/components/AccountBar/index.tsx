import { useRef, useState, useEffect } from "react";
import { ChevronsUpDown, Settings, Plus, FolderGit2 } from "lucide-react";
import type { Session, T } from "@/models/Workspace.model";
import SavedAccounts from "../SavedAccounts";

export default function AccountBar({
  session,
  t,
  busy,
  settings,
  onSettings,
  onSwitch,
}: {
  session: Session;
  t: T;
  busy: boolean;
  settings: boolean;
  onSettings: () => void;
  onSwitch: (key?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const { account, avatarUrl, accounts, owner } = session;
  const local = account.provider === "Local";
  const label = t("切换账号", "Switch account");
  const title = t("设置", "Settings");
  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  function choose(key?: string) {
    setOpen(false);
    onSwitch(key);
  }
  return (
    <div className="relative mt-2 flex items-center gap-1 border-t pt-2">
      <div
        ref={container}
        className="min-w-0 flex-1"
        onKeyDown={(e) => {
          if (open && e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
            trigger.current?.focus();
          }
        }}
      >
        <button
          ref={trigger}
          aria-label={label}
          title={label}
          aria-expanded={open}
          disabled={busy}
          onClick={() => setOpen(!open)}
          className="row w-full rounded-lg p-1.5 text-left hover:bg-tone aria-expanded:bg-tone"
        >
          <span
            aria-hidden="true"
            className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-line/60 text-xs font-medium uppercase"
          >
            {local ? <FolderGit2 /> : account.login.slice(0, 2)}
            {avatarUrl && (
              <img
                src={avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 size-full object-cover bg-tone"
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
            )}
          </span>
          <span className="flex-1 truncate text-[13px] font-medium">
            {local ? "" : "@"}
            {account.login}
            <span className="block hint truncate">
              {local ? t("本地文件夹", "Local folder") : account.host}
            </span>
          </span>
          <ChevronsUpDown className="text-muted" />
        </button>
        {open && (
          <div
            className="absolute bottom-full left-0 mb-1 w-64 max-w-[calc(100vw-24px)] max-h-[65dvh] overflow-auto rounded-xl border bg-paper p-2 shadow-lg space-y-2"
            role="group"
            aria-label={label}
          >
            <SavedAccounts
              {...{ accounts, owner, t, busy }}
              onSwitch={choose}
            />
            <button
              className="nav text-[13px]"
              disabled={busy}
              onClick={() => choose()}
            >
              <Plus />
              {t("打开其他工作区", "Open another workspace")}
            </button>
          </div>
        )}
      </div>
      <button
        className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-tone hover:text-ink aria-[current=page]:bg-tone aria-[current=page]:text-ink"
        title={title}
        aria-label={title}
        aria-current={settings ? "page" : undefined}
        onClick={onSettings}
      >
        <Settings className="size-[18px]" />
      </button>
    </div>
  );
}
