import { useEffect, useState } from "react";
import { useWorkspace } from "@/contexts/Workspace.context";
import { attention, key, short, type State } from "@/models/Workspace.model";
import { ArrowUpRight, ChevronRight, GitFork, Layers3 } from "lucide-react";
import { roles, role } from "../../locales/factory";
import FlowProgress from "../FlowProgress";
import TeamIcon from "../TeamIcon";
import { status } from "@/locales/workspace";

const tile =
  "rounded-xl bg-tone/75 border border-line/70 hover:opacity-100 transition motion-safe:hover:-translate-y-1 hover:border-muted/60 hover:shadow-md text-left min-w-0";
export default function FactoryMap({
  repos,
  states,
}: {
  repos: string[];
  states: State[];
}) {
  const {
    board: { t, go, more, loading, moreProjects, search },
    preferences: { states: history },
  } = useWorkspace();
  const running = states.filter((s) => s.status === "running");
  const waiting = states.filter(attention);
  const team = roles(t);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const midnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    );
    const timer = setTimeout(
      () => setNow(new Date()),
      Math.max(0, midnight.getTime() - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [now]);
  const days = Array.from(
    { length: 7 },
    (_, i) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i),
  );
  const counts = days.map(
    (day) =>
      history.filter(
        (s) => new Date(s.started).toDateString() === day.toDateString(),
      ).length,
  );
  const peak = Math.max(...counts, 1);
  function open(s: State) {
    go({
      view: "factory",
      repo: s.repo,
      from: "*",
      issue: String(s.number),
      run: s.id,
      tab: s.status === "review" ? "acceptance" : "runs",
    });
  }
  return (
    <>
      {states.length > 0 && (
        <FlowProgress
          states={history
            .filter((item) => states.some((s) => key(s) === key(item)))
            .concat(
              states.filter((s) => !history.some((item) => item.id === s.id)),
            )}
        />
      )}
      <section className="grid gap-5 lg:grid-cols-[1.2fr_1fr_1.1fr] items-center border-y py-5">
        <div className="flex justify-between gap-2 sm:justify-around lg:justify-between">
          {[running.length, waiting.length, repos.length].map((n, i) => (
            <div key={i}>
              <strong
                className={
                  "block text-4xl font-semibold tracking-tight tabular-nums " +
                  (i === 1 ? "text-warn" : "")
                }
              >
                {n}
              </strong>
              <span className="hint">
                {
                  [
                    t("运行中", "Working"),
                    t("需要你", "Needs You"),
                    t("已加载项目", "Projects loaded"),
                  ][i]
                }
              </span>
            </div>
          ))}
        </div>
        <button
          className={tile + " p-4 bg-orange-500/5 border-orange-500/25"}
          onClick={() => go({ view: waiting.length ? "attention" : "live" })}
        >
          <span className="row">
            <TeamIcon index={0} size={38} />
            <span>
              <b>FlowAgent</b>
              <span className="hint block">
                {t("团队调度", "Team coordinator")}
              </span>
            </span>
            <ArrowUpRight className="ml-auto" />
          </span>
          <span className="block mt-3 text-[13px]">
            {waiting.length
              ? t(
                  "有 " + waiting.length + " 项等你处理",
                  "Review " + waiting.length + " items",
                )
              : t("查看任务分派", "View assignments")}
          </span>
        </button>
        <div>
          <div className="row justify-between hint">
            {t("工作区 · 近 7 天启动次数", "Workspace · Starts in 7 days")}
            <b className="text-ink">{counts.reduce((a, b) => a + b, 0)}</b>
          </div>
          <div className="flex gap-2 mt-2">
            {days.map((day, i) => (
              <div
                className="flex-1 text-center text-[11px] text-muted"
                key={day.getTime()}
              >
                <div className="h-16 flex flex-col justify-end">
                  <span>{counts[i]}</span>
                  <div
                    className={
                      "rounded-t-sm min-h-0.5 transition-[height] motion-reduce:transition-none " +
                      (i === 6 ? "bg-orange-500" : "bg-orange-500/35")
                    }
                    style={{ height: (counts[i] * 46) / peak }}
                  />
                </div>
                {day.getMonth() + 1}/{day.getDate()}
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className="row justify-between">
        <h2>{t("团队分工", "Team")}</h2>
        <button className="row hint" onClick={() => go({ view: "bots" })}>
          {t("管理角色", "Manage bots")}
          <ChevronRight />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {team.slice(1).map(([name, desc], i) => {
          const matches = running.filter((s) => role(s) === i + 1);
          return (
            <button
              key={name}
              className={tile + " p-3.5"}
              onClick={() =>
                matches.length
                  ? open(matches[0])
                  : go({ view: i === 3 ? "live" : "bots" })
              }
            >
              <span className="row">
                <TeamIcon index={i + 1} size={36} />
                <span>
                  <b>{name}</b>
                  <span className="block hint">{desc}</span>
                </span>
                <span className="ml-auto text-muted">{matches.length}</span>
              </span>
              <span className="row mt-3 border-t pt-3 hint">
                <span
                  className={
                    matches.length
                      ? "size-2 rounded-full bg-good motion-safe:animate-pulse"
                      : "size-2 rounded-full bg-muted/40"
                  }
                />
                <span className="truncate">
                  {matches.length ? key(matches[0]) : t("空闲", "Idle")}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <h2 className="row pt-1">
        <Layers3 />
        {t("项目", "Projects")}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {repos.map((repo) => {
          const items = states.filter((s) => s.repo === repo);
          const busy = items.filter((s) => s.status === "running");
          const todo = items.filter(attention);
          return (
            <button
              key={repo}
              className={tile + " p-3.5 space-y-3"}
              onClick={() => go({ view: "live", repo })}
            >
              <span className="row">
                <GitFork />
                <b className="truncate">{short(repo)}</b>
                <ChevronRight className="ml-auto text-muted" />
              </span>
              <span className="block hint truncate">{repo}</span>
              <span className="row !gap-1">
                {team.map(([name], i) => (
                  <span
                    key={name}
                    className={
                      busy.some((s) => role(s) === i) || (!i && busy.length)
                        ? ""
                        : "opacity-50"
                    }
                  >
                    <TeamIcon index={i} size={24} />
                  </span>
                ))}
              </span>
              <span className="row border-t pt-3 text-xs">
                <span
                  className="size-2 bg-good rounded-full"
                  hidden={!busy.length}
                />
                {busy.length} {t("运行中", "working")}
                {!!todo.length && (
                  <span className="text-warn ml-auto">
                    {todo.length} {t("需要你", "need you")}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {!repos.length && (
        <p className="panel text-muted">
          {loading
            ? t("加载项目中…", "Loading projects…")
            : search
              ? t("没有匹配的仓库或编号", "No matching project or number")
              : t("暂无可用项目", "No projects available")}
        </p>
      )}
      {more && (
        <button className="btn" disabled={loading} onClick={moreProjects}>
          {t("更多项目", "More projects")}
        </button>
      )}
      {!!states.length && (
        <section className="rounded-xl border divide-y bg-wash">
          {states.slice(0, 6).map((s) => (
            <button
              key={s.id}
              onClick={() => open(s)}
              className="row px-4 py-2.5 w-full text-xs text-left hover:bg-tone"
            >
              <TeamIcon index={role(s)} size={22} />
              <span className="min-w-0">
                {key(s)}
                {!!s.botPath?.length && (
                  <span className="block hint [overflow-wrap:anywhere]">
                    FlowAgent → {s.botPath.join(" → ")}
                  </span>
                )}
              </span>
              <span
                className={
                  "ml-auto " + (attention(s) ? "text-warn" : "text-muted")
                }
              >
                {status(s, t)}
              </span>
              <ArrowUpRight />
            </button>
          ))}
        </section>
      )}
    </>
  );
}
