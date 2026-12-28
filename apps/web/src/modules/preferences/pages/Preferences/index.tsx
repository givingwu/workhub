import FlowRuntime from "../../components/FlowRuntime";
import { ExternalLink } from "lucide-react";
import BotEditor from "../../components/BotEditor";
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
      <FlowRuntime {...{ session, api, t, update }} />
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
