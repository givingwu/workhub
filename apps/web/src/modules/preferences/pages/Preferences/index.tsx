import { Settings2, History, ChevronRight } from "lucide-react";
import Appearance from "../../components/Appearance";
import FlowRuntime from "../../components/FlowRuntime";
import RunMetrics from "../../components/RunMetrics";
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
  states,
  bots,
  update,
  go,
  activity,
}: {
  session: Session;
  api: Api;
  t: T;
  states: State[];
  bots: boolean;
  update: (s: Session) => void;
  go: Go;
  activity: boolean;
}) {
  const local = session.account.provider === "Local";
  if (bots && !local)
    return (
      <>
        <h1>Bots</h1>
        <FlowRuntime {...{ session, api, t, update }} />
        <BotEditor {...{ session, api, update, t }} />
      </>
    );
  return (
    <div className="mx-auto w-full max-w-[760px] space-y-7 py-2 sm:py-6">
      <h1>{t("设置", "Settings")}</h1>
      {!local && (
        <nav
          className="flex gap-6 border-b"
          aria-label={t("设置分类", "Settings categories")}
        >
          {(
            [
              ["", Settings2, t("常规", "General")],
              ["activity", History, t("运行记录", "Activity")],
            ] as const
          ).map(([tab, Icon, name]) => (
            <button
              key={tab}
              aria-current={activity === !!tab ? "page" : undefined}
              className="row pb-3 px-1 -mb-px text-muted border-b-2 border-transparent aria-[current=page]:border-ink aria-[current=page]:text-ink aria-[current=page]:font-medium"
              onClick={() => go({ tab })}
            >
              <Icon />
              {name}
            </button>
          ))}
        </nav>
      )}
      {local || !activity ? (
        <>
          <Appearance t={t} />
          <FlowRuntime {...{ session, api, t, update }} />
        </>
      ) : (
        <>
          <RunMetrics session={session} t={t} />
          <section className="space-y-3">
            <h2>
              {t("历史记录", "History")} · {states.length}
            </h2>
            {states.length === 0 ? (
              <p className="hint">{t("暂无运行记录", "No runs yet")}</p>
            ) : (
              <div className="rounded-xl border divide-y">
                {states.map((s) => (
                  <button
                    key={s.id}
                    className="flex items-center gap-3 px-4 py-3 w-full text-left hover:bg-wash"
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
                    <span className="flex-1 min-w-0">
                      <span className="block truncate font-medium">
                        {key(s)}
                      </span>
                      <span className="block hint mt-1">
                        {s.id.slice(0, 8)} ·{" "}
                        {new Date(s.started).toLocaleString()}
                      </span>
                    </span>
                    <ChevronRight className="text-muted" />
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
