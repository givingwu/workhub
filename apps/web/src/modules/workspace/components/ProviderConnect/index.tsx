import { useState } from "react";
import { ArrowRight, ChevronDown, FolderGit2, Server } from "lucide-react";
import { message } from "@/locales/workspace";
import type { Account, T } from "@/models/Workspace.model";
import ProviderLogo from "../ProviderLogo";

export default function ProviderConnect({
  hosts,
  t,
  connect,
  busy,
  clear,
}: {
  hosts: string[];
  t: T;
  connect: (provider: Account["provider"], host?: string) => void;
  busy: boolean;
  clear: () => void;
}) {
  const [custom, setCustom] = useState(false);
  const [provider, setProvider] = useState<"GitHub" | "GitLab">("GitLab");
  const [value, setValue] = useState("");
  const host = value
    .trim()
    .replace(/^https:\/\//i, "")
    .replace(/\/$/, "")
    .toLowerCase();
  const valid =
    host.length <= 253 &&
    host.includes(".") &&
    /[a-z]/.test(host.split(".").at(-1)!) &&
    host
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  return (
    <div className="space-y-3">
      <div className="divide-y rounded-xl border overflow-hidden">
        {(["GitHub", "GitLab", "Local"] as const).map((kind) => (
          <button
            className="flex w-full items-center gap-3 px-4 py-3.5 font-medium hover:bg-tone focus-visible:-outline-offset-2"
            key={kind}
            disabled={busy}
            onClick={() => connect(kind)}
          >
            {kind === "Local" ? (
              <FolderGit2 className="size-5" />
            ) : (
              <ProviderLogo gh={kind === "GitHub"} />
            )}
            {kind === "Local"
              ? t("打开本地文件夹", "Open local folder")
              : t("连接 ", "Connect ") + kind}
            <ArrowRight className="ml-auto text-muted" />
          </button>
        ))}
      </div>
      <button
        type="button"
        className="row text-[13px] text-muted hover:text-ink px-1 py-1"
        aria-expanded={custom}
        disabled={busy}
        onClick={() => {
          clear();
          setCustom(!custom);
        }}
      >
        <Server />
        {t("连接企业或自建实例", "Enterprise or self-hosted server")}
        <ChevronDown className={custom ? "rotate-180" : ""} />
      </button>
      {custom && (
        <form
          className="space-y-3 rounded-xl bg-wash p-4 border"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !busy) connect(provider, host);
          }}
        >
          <div className="grid grid-cols-2 gap-1 bg-tone rounded-lg p-1">
            {(["GitHub", "GitLab"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                disabled={busy}
                aria-pressed={provider === kind}
                onClick={() => {
                  clear();
                  setProvider(kind);
                  setValue("");
                }}
                className={
                  "row justify-center py-2 rounded-md " +
                  (kind === provider
                    ? "bg-paper shadow-xs font-medium"
                    : "text-muted")
                }
              >
                <ProviderLogo gh={kind === "GitHub"} />
                {kind}
              </button>
            ))}
          </div>
          <label className="block text-[13px]">
            {t("实例地址", "Instance URL")}
            <input
              autoComplete="off"
              className="block w-full mt-1.5"
              value={value}
              disabled={busy}
              placeholder={
                provider === "GitHub"
                  ? "github.example.com"
                  : "gitlab.example.com"
              }
              onChange={(e) => {
                clear();
                setValue(e.target.value);
              }}
            />
          </label>
          {value && !valid ? (
            <p role="alert" className="text-xs text-bad">
              {message("HOST", t)}
            </p>
          ) : (
            valid && (
              <p className="hint break-all">
                {provider === "GitLab" && hosts.includes(host) ? (
                  t("本机已登录", "Signed in locally")
                ) : (
                  <code>
                    {provider === "GitHub" ? "gh" : "glab"} auth login
                    --hostname {host}
                  </code>
                )}
              </p>
            )
          )}
          <button className="primary w-full" disabled={busy || !valid}>
            {t("连接实例", "Connect server")}
            <ArrowRight />
          </button>
        </form>
      )}
    </div>
  );
}
