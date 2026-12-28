import { Skeleton } from "@/components/Skeleton";
import { type Account, type T } from "@/models/Workspace.model";
import type { Result } from "@/services/WorkhubApi.service";
import { ArrowRight } from "lucide-react";
import { loginMessages } from "../../../locales/login";
import ProviderConnect from "../../ProviderConnect";
import ProviderLogo from "../../ProviderLogo";
import SavedAccounts from "../../SavedAccounts";

import type { ReactNode } from "react";
import { Brand } from "../Brand";
type Props = {
  session?: Result<"session">;
  hosts: string[];
  language: ReactNode;
  theme: ReactNode;
  t: T;
  busy: boolean;
  changeAccount: (key?: string) => Promise<void>;
  connect: (provider?: Account["provider"], host?: string) => Promise<void>;
  alert: ReactNode;
  error?: string;
  clear: () => void;
  disconnect: () => void;
};
export function WorkspaceLogin({
  session,
  hosts,
  language,
  theme,
  t,
  busy,
  changeAccount,
  connect,
  alert,
  error,
  clear,
  disconnect,
}: Props) {
  const labels = loginMessages(t);
  const accounts = session?.accounts;
  const available = hosts.filter(
    (host) =>
      host !== "gitlab.com" &&
      !accounts?.some(
        (item) =>
          item.account.provider === "GitLab" && item.account.host === host,
      ),
  );
  return (
    <main className="min-h-dvh bg-wash flex flex-col px-4 pb-10">
      <div className="row justify-end py-5 sm:px-3">
        {language}
        {theme}
      </div>
      <section className="mx-auto my-auto w-full min-w-0 max-w-[420px] rounded-2xl border bg-paper p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-center justify-between">
          <Brand />
          {session?.demo && (
            <span className="hint rounded-md bg-tone px-2 py-1">
              {labels.demo}
            </span>
          )}
        </div>
        <h1>{accounts?.length ? labels.choose : labels.open}</h1>
        {alert}
        {busy && <Skeleton kind="line" />}
        <SavedAccounts {...{ accounts, t, busy }} onSwitch={changeAccount} />
        {!!available.length && (
          <section className="space-y-2">
            <h3 className="hint px-2">{labels.local}</h3>
            {available.map((host) => (
              <button
                key={host}
                className="row w-full border rounded-xl p-3 hover:bg-tone"
                disabled={busy}
                onClick={() => connect("GitLab", host)}
              >
                <ProviderLogo gh={false} />
                <span className="truncate">{host}</span>
                <ArrowRight className="ml-auto text-muted" />
              </button>
            ))}
          </section>
        )}
        <div className="space-y-2">
          {!!(accounts?.length || available.length) && (
            <h3 className="hint px-2">{labels.options}</h3>
          )}
          <ProviderConnect {...{ hosts, busy, t, connect }} clear={clear} />
        </div>
        <details className="border-t pt-4 text-[13px] text-muted">
          <summary>{labels.help}</summary>
          <p className="mt-3">
            {session?.demo ? labels.demoHint : labels.cliHint}
          </p>
          {!session?.demo && (
            <pre className="mt-3">
              gh auth login
              <br />
              glab auth login --hostname {hosts[0] || "gitlab.com"}
            </pre>
          )}
        </details>
        {error && !session && (
          <button className="btn" onClick={disconnect}>
            {labels.disconnect}
          </button>
        )}
      </section>
      <div className="h-8 shrink-0" />
    </main>
  );
}
