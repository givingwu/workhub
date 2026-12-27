import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { message } from "@/locales/workspace";
import { type T } from "@/models/Workspace.model";
import ProviderLogo from "../ProviderLogo";

export default function GitLabConnect({
  hosts,
  t,
  connect,
  busy,
  clear,
}: {
  hosts: string[];
  t: T;
  connect: (provider: "GitLab", host: string) => void;
  busy: boolean;
  clear: () => void;
}) {
  const first = hosts.find((h) => h !== "gitlab.com");
  const [custom, choose] = useState(!!first && hosts[0] !== "gitlab.com");
  const [value, set] = useState(first || "");
  const selected = custom
    ? value
        .trim()
        .replace(/^https:\/\//i, "")
        .replace(/\/$/, "")
        .toLowerCase()
    : "gitlab.com";
  const valid =
    selected.length <= 253 &&
    selected.includes(".") &&
    selected
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
    /[a-z]/.test(selected.split(".").at(-1)!);
  return (
    <form
      className="space-y-3 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) connect("GitLab", selected);
      }}
    >
      <div className="row">
        <ProviderLogo gh={false} />
        <strong>GitLab</strong>
        {hosts.includes(selected) && (
          <span className="ml-auto text-good text-xs">
            ✓ {t("本机已登录", "Signed in locally")}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 rounded-lg bg-tone p-1 text-[13px]">
        {["GitLab.com", "Self-managed GitLab"].map((name, i) => (
          <button
            type="button"
            key={name}
            disabled={busy}
            aria-pressed={custom === !!i}
            className={
              "rounded-md px-1 py-2 " +
              (custom === !!i ? "bg-paper shadow-xs font-medium" : "text-muted")
            }
            onClick={() => {
              choose(!!i);
              clear();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {custom && (
        <label className="block text-[13px]">
          {t("实例地址", "Instance URL")}
          <input
            className="block w-full mt-1.5"
            placeholder="https://gitlab.example.com"
            autoComplete="off"
            spellCheck={false}
            value={value}
            disabled={busy}
            onChange={(e) => {
              set(e.target.value);
              clear();
            }}
          />
          {value && !valid && (
            <span role="alert" className="text-bad text-xs">
              {message("HOST", t)}
            </span>
          )}
        </label>
      )}
      {custom &&
        hosts
          .filter((h) => h !== "gitlab.com" && h !== selected)
          .map((h) => (
            <button
              key={h}
              type="button"
              disabled={busy}
              className="btn w-full break-all"
              onClick={() => {
                set(h);
                connect("GitLab", h);
              }}
            >
              {h}
              <ArrowRight className="ml-auto" />
            </button>
          ))}
      {valid && !hosts.includes(selected) && (
        <p className="hint">
          {t("如未登录，请在终端执行", "If signed out, run in Terminal")}{" "}
          <code className="break-all">
            glab auth login --hostname {selected}
          </code>
        </p>
      )}
      <button
        className="btn w-full min-h-11 !text-[15px] !px-4"
        disabled={busy || !valid}
      >
        <ProviderLogo gh={false} />
        {t("连接 GitLab", "Connect GitLab")}
        <ArrowRight className="ml-auto" />
      </button>
    </form>
  );
}
