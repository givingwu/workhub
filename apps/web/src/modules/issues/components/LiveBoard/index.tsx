import { useWorkspace } from "@/contexts/Workspace.context";
import {
  attention,
  key,
  short,
  type State,
  type Issue,
} from "@/models/Workspace.model";
import { status, message } from "@/locales/workspace";
import { ChevronDown, Monitor, RefreshCw, ArrowUpRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useIssueBatches } from "../../hooks/issue-batches.hook";
import { role, roles } from "../../locales/factory";
import TeamIcon from "../TeamIcon";
import RunMonitors from "../RunMonitor";

type Task = Pick<Issue, "number" | "repo"> & {
  title?: string;
  closed?: boolean;
  state?: State;
};
function stage({ state: s, closed }: Task) {
  if (attention(s)) return 3;
  if (s?.status === "running") return role(s) >= 3 ? 2 : 1;
  return closed || s ? 4 : 0;
}
function useCardMotion() {
  const board = useRef<HTMLDivElement>(null);
  const previous = useRef(
    new Map<string, { x: number; y: number; stage?: string }>(),
  );
  useLayoutEffect(() => {
    const next = new Map<string, { x: number; y: number; stage?: string }>();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const container = board.current!;
    const origin = container.getBoundingClientRect();
    for (const card of container.querySelectorAll<HTMLElement>("[data-task]")) {
      const id = card.dataset.task!;
      const rect = card.getBoundingClientRect();
      const pos = {
        x: rect.x - origin.x,
        y: rect.y - origin.y + container.scrollTop,
        stage: card.dataset.stage,
      };
      next.set(id, pos);
      const old = previous.current.get(id);
      if (
        !old ||
        old.stage === pos.stage ||
        reduced ||
        card.getAnimations().length ||
        (old.x === pos.x && old.y === pos.y)
      )
        continue;
      card.animate(
        [
          {
            transform:
              "translate(" +
              (old.x - pos.x) +
              "px," +
              (old.y - pos.y) +
              "px) rotate(-2deg)",
            zIndex: 3,
          },
          { transform: "none", zIndex: 3 },
        ],
        { duration: 480, easing: "cubic-bezier(.22,.78,.22,1)" },
      );
    }
    previous.current = next;
  });
  return board;
}
export default function LiveBoard({ repo }: { repo: string }) {
  const {
    board: {
      t,
      go,
      latest,
      projects,
      api,
      refresh,
      search,
      loading,
      more,
      moreProjects,
      reload,
    },
  } = useWorkspace();
  const sources = repo ? [repo] : projects;
  const { batches, pending, load } = useIssueBatches({
    api,
    sources,
    mine: false,
    queue: false,
    todo: [],
    refresh,
  });
  const tasks = new Map<string, Task>();
  for (const source of sources)
    for (const issue of batches[source]?.issues ?? [])
      tasks.set(key(issue), issue);
  for (const s of latest)
    if (!repo || s.repo === repo)
      tasks.set(key(s), {
        number: s.number,
        repo: s.repo,
        ...tasks.get(key(s)),
        state: s,
      });
  const query = search.trim().toLowerCase();
  const rows = [...tasks.values()].filter((item) =>
    (key(item) + " " + (item.title || "")).toLowerCase().includes(query),
  );
  const states = rows.flatMap((item) => (item.state ? [item.state] : []));
  const team = roles(t);
  const [filter, setFilter] = useState<number>();
  const [expanded, setExpanded] = useState(true);
  const visible = rows.filter(
    (r) => filter === undefined || (r.state && role(r.state) === filter),
  );
  const monitors = visible
    .flatMap((r) => (r.state ? [r.state] : []))
    .sort((a, b) => priority(a) - priority(b))
    .slice(0, 4);
  function priority(s: State) {
    return s.status === "running"
      ? 0
      : s.status === "approval"
        ? 1
        : attention(s)
          ? 2
          : 3;
  }
  const board = useCardMotion();
  const next = sources.find((p) => batches[p]?.more && !batches[p].error);
  const labels = [
    t("待开始", "Planned"),
    t("执行中", "Building"),
    t("验证中", "Proving"),
    t("需要你", "Needs You"),
    t("已结束", "Finished"),
  ];
  function open(item: Task, tab = "runs") {
    go({
      view: "live",
      repo: item.repo,
      issue: String(item.number),
      from: repo || "*",
      run: item.state?.id || "",
      tab: item.state ? tab : "",
    });
  }
  return (
    <>
      {sources.map(
        (p) =>
          batches[p]?.error && (
            <div role="alert" key={p} className="row flex-wrap text-bad">
              {p} · {message(batches[p].error!, t)}
              <button
                className="btn"
                disabled={pending}
                onClick={() => load(p)}
              >
                {t("重试", "Retry")}
              </button>
            </div>
          ),
      )}
      <div className="grid xl:grid-cols-[158px_minmax(0,1fr)] gap-4">
        <aside className="xl:border-r xl:pr-3">
          <h2 className="hint mb-2">{t("按执行角色筛选", "Filter by role")}</h2>
          <div className="flex gap-1 flex-wrap xl:flex-col">
            {team.map(([name, desc], i) => {
              const count = states.filter((s) => role(s) === i).length;
              return (
                <button
                  key={name}
                  className={
                    "row text-left rounded-lg p-1.5 hover:bg-tone text-xs " +
                    (filter === i ? "bg-tone ring-1 ring-muted" : "")
                  }
                  aria-pressed={filter === i}
                  onClick={() => setFilter(filter === i ? undefined : i)}
                >
                  <TeamIcon index={i} />
                  <span className="flex-1">
                    <b>{name}</b>
                    <span className="hidden xl:block text-[11px] mt-0.5 text-muted">
                      {desc}
                    </span>
                  </span>
                  <span className="text-muted">{count}</span>
                </button>
              );
            })}
          </div>
          {filter !== undefined && (
            <button className="btn mt-2" onClick={() => setFilter(undefined)}>
              {t("清除筛选", "Clear filter")}
            </button>
          )}
        </aside>
        <div className="space-y-4 min-w-0">
          <div
            ref={board}
            className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 lg:max-h-[max(27rem,50dvh)] lg:overflow-y-auto"
          >
            {labels.map((title, i) => {
              const list = visible.filter((item) => stage(item) === i);
              return (
                <section
                  key={i}
                  className={
                    "rounded-xl border p-2 space-y-2 min-w-0 lg:min-h-72 " +
                    (i === 3
                      ? "bg-orange-500/10 border-orange-500/35"
                      : "bg-wash")
                  }
                >
                  <h2
                    className={
                      "row px-1 py-1 text-[13px] " +
                      (i === 3 ? "text-warn" : "")
                    }
                  >
                    {title}
                    <span className="ml-auto font-normal">{list.length}</span>
                  </h2>
                  {list.map((item) => {
                    const s = item.state;
                    const index = s ? role(s) : 0;
                    return (
                      <button
                        key={key(item)}
                        data-task={key(item)}
                        data-stage={i}
                        onClick={() =>
                          open(
                            item,
                            s?.status === "review" ? "acceptance" : "runs",
                          )
                        }
                        className={
                          "group relative block text-left w-full rounded-lg border shadow-sm p-2 hover:opacity-100 hover:border-muted transition-colors " +
                          (i === 3
                            ? "bg-orange-500/10 border-orange-500/30"
                            : "bg-tone")
                        }
                      >
                        <span
                          className="block font-semibold text-[13px] line-clamp-2"
                          title={item.title}
                        >
                          {item.title || key(item)}
                        </span>
                        <span className="row my-1.5 text-[11px] text-muted">
                          {s && <TeamIcon index={index} size={19} />}
                          <span className="truncate">
                            {repo && s
                              ? s.assignedBot || team[index][0]
                              : short(item.repo)}
                            {!repo && s?.assignedBot && " · " + s.assignedBot}
                          </span>
                          <span className="ml-auto">#{item.number}</span>
                        </span>
                        <span
                          className={
                            "row text-xs " +
                            (i === 3 ? "text-warn" : "text-muted")
                          }
                        >
                          {s
                            ? status(s, t)
                            : item.closed
                              ? t("已关闭", "Closed")
                              : t("查看议题", "View issue")}
                          <ArrowUpRight className="size-3 ml-auto opacity-0 group-hover:opacity-100" />
                        </span>
                        {s?.status === "running" && (
                          <span className="block mt-2 h-0.5 rounded bg-good motion-safe:animate-pulse" />
                        )}
                      </button>
                    );
                  })}
                  {!list.length && (
                    <p className="hint p-2 text-center">
                      {pending || loading ? "…" : "—"}
                    </p>
                  )}
                </section>
              );
            })}
          </div>
          {!visible.length && !pending && !loading && (
            <p className="hint">
              {t("当前范围暂无匹配的议题", "No matching issues in this scope")}
            </p>
          )}
          <div className="row flex-wrap">
            <button
              className="row font-medium mr-auto"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <Monitor />
              {t("运行现场", "Live monitors")} · {monitors.length}
              <ChevronDown className={expanded ? "" : "-rotate-90"} />
            </button>
            {next ? (
              <button
                className="btn"
                disabled={pending}
                onClick={() => load(next)}
              >
                {t("加载更多", "Load more")}
              </button>
            ) : (
              more &&
              !repo && (
                <button
                  className="btn"
                  disabled={loading}
                  onClick={moreProjects}
                >
                  {t("更多项目", "More projects")}
                </button>
              )
            )}
            <button className="btn" disabled={pending} onClick={reload}>
              <RefreshCw
                className={pending ? "motion-safe:animate-spin" : ""}
              />
              {t("刷新", "Refresh")}
            </button>
          </div>
          {expanded &&
            (monitors.length ? (
              <RunMonitors
                states={monitors}
                open={(s, tab) =>
                  open({ repo: s.repo, number: s.number, state: s }, tab)
                }
              />
            ) : (
              <p className="hint">
                {t(
                  "打开议题并启动运行后，可在这里查看执行记录。",
                  "Start a run from an issue to see its activity here.",
                )}
              </p>
            ))}
        </div>
      </div>
    </>
  );
}
