import { useState } from "react";
import { ExternalLink } from "lucide-react";
import BotEditor from "../../components/BotEditor";
import { Skeleton } from "@/components/Skeleton";
import { message } from "@/locales/workspace";
import {
  key,
  type Session,
  type Api,
  type T,
  type State,
} from "@/models/Workspace.model";
import type { Go } from "@/contexts/Workspace.context";
export default function Preferences({
  session,
  api,
  t,
  language,
  disconnect,
  states,
  bots,
  update,
  go,
}: {
  session: Session;
  api: Api;
  t: T;
  language: React.ReactNode;
  disconnect: () => void;
  states: State[];
  bots: boolean;
  update: (s: Session) => void;
  go: Go;
}) {
  const [checking, check] = useState(false),
    [notice, notify] = useState("");
  return (
    <>
      <h1>{bots ? "Bots" : t("设置", "Settings")}</h1>
      {!bots && (
        <div className="panel">
          <h2>
            {session.account?.provider} · @{session.account?.login} ·{" "}
            {session.account?.host}
          </h2>
          <div className="row flex-wrap">
            {language}
            <button className="btn" onClick={disconnect}>
              {t("切换账号", "Switch account")}
            </button>
          </div>
        </div>
      )}
      <div className="panel">
        <h2>Local Runner · {session.runtime || message("BOT", t)}</h2>
        <p className="text-muted">
          FlowAgent · ReAct ·{" "}
          {t(
            "自定义 Bot 指令在启动时冻结。每次写入隔离工作树前需要审批。",
            "Bot instructions are frozen on start. Worktree writes require approval.",
          )}
        </p>
        <button
          className="btn"
          disabled={checking}
          onClick={async () => {
            check(true);
            try {
              const latest = await api.capabilities();
              update({
                ...session,
                runtime: latest.runtime || "",
                candidates: latest.candidates,
                roster: latest.roster,
              });
              notify("");
            } catch (e) {
              notify(message((e as Error).message, t));
            } finally {
              check(false);
            }
          }}
        >
          {t("重新检测环境", "Check runtime")}
        </button>
        {session.candidates?.[0]?.reason && (
          <p className="text-bad">{message(session.candidates[0].reason, t)}</p>
        )}
        {checking && <Skeleton kind="line" />}
        {notice && (
          <p role="alert" className="text-bad">
            {notice}
          </p>
        )}
      </div>
      {bots ? (
        <BotEditor {...{ session, api, update, t }} />
      ) : (
        <section className="panel">
          <h2>
            {t("历史记录", "History")} · {states.length}
          </h2>
          {states.map((s) => (
            <button
              key={s.id}
              className="nav flex-wrap"
              onClick={() =>
                go({
                  view: "board",
                  repo: s.repo,
                  issue: String(s.number),
                  run: s.id,
                  tab: "runs",
                })
              }
            >
              {key(s)} · {s.id.slice(0, 8)}{" "}
              <span className="hint">
                {new Date(s.started).toLocaleString()}
              </span>
              <ExternalLink />
            </button>
          ))}
        </section>
      )}
    </>
  );
}
