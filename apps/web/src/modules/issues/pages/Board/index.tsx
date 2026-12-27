import { useIssueBatches, type Batch } from "../../hooks/issue-batches.hook";
import { Skeleton } from "@/components/Skeleton";
import { useEffect, useState, useDeferredValue } from "react";
import {
  Columns3,
  List,
  Search,
  ListFilter,
  SquareCheck,
  Square,
  ExternalLink,
  BookMarked,
  UserRound,
  ArrowUpRight,
  ChevronDown,
  CircleAlert,
  Circle,
  CircleDashed,
  CircleCheck,
  LoaderCircle,
  RefreshCw,
  Clock3,
  Activity,
  CircleX,
} from "lucide-react";
import { status, message } from "@/locales/workspace";
import {
  type T,
  type Issue,
  type State,
  type Account,
  type Api,
  lane,
  short,
  key,
} from "@/models/Workspace.model";
import type { Go } from "@/contexts/Workspace.context";
import { Link } from "@tanstack/react-router";

type Snapshot = {
  scope: string;
  term: string;
  filter: string;
  scroll: number;
  batches: Record<string, Batch>;
};
type Props = {
  memory: Snapshot | null;
  remember: (snapshot: Snapshot) => void;
  queue?: boolean;
  t: T;
  q: URLSearchParams;
  api: Api;
  go: Go;
  projects: string[];
  loading: boolean;
  more: boolean;
  latest: State[];
  todo: State[];
  search: string;
  account: Account;
  refresh: number;
  reload: () => void;
  moreProjects: () => void;
};
export default function Board(props: Props) {
  const scope = props.queue
    ? "queue"
    : JSON.stringify([props.q.get("repo"), props.q.has("all")]);
  return <ScopedBoard key={scope} scope={scope} {...props} />;
}

function ScopedBoard({
  scope,
  t,
  q,
  api,
  go,
  projects,
  loading,
  more,
  latest,
  todo,
  search,
  account,
  refresh,
  reload,
  moreProjects,
  memory,
  remember,
  queue = false,
}: Props & { scope: string }) {
  const repo = q.get("repo") || "",
    mine = !q.has("all"),
    list = q.has("list") || queue;

  const [saved] = useState(() => (memory?.scope === scope ? memory : null));
  const [term, setTerm] = useState(saved?.term ?? "");
  const [filter, setFilter] = useState(saved?.filter ?? "");
  const [areFiltersVisible, setFiltersVisible] = useState(false);

  const deferredTerm = useDeferredValue(term);
  useEffect(() => {
    window.scrollTo(0, saved?.scroll ?? 0);
  }, [saved]);
  const sources = queue ? todo.map(key) : repo ? [repo] : projects;
  const { batches, pending, load } = useIssueBatches({
    api,
    sources,
    mine,
    queue,
    todo,
    refresh,
    initialBatches: saved?.batches,
  });
  const labels = [
    t("待处理", "Needs attention"),
    t("进行中", "In progress"),
    t("待开始", "To start"),
    t("已关闭", "Closed"),
  ];
  const icons = [CircleAlert, LoaderCircle, Circle, CircleCheck],
    colors = ["text-warn", "text-info", "text-muted", "text-good"];
  const statesByIssue = new Map(
    latest.map((runState) => [key(runState), runState]),
  );
  const issues = [
    ...new Map(
      sources
        .flatMap((source) => batches[source]?.issues ?? [])
        .map((issue) => [key(issue), issue]),
    ).values(),
  ];
  const rows = issues.filter(
    (issue) =>
      [deferredTerm, search.startsWith("https:") ? "" : search].every((v) =>
        (key(issue) + " " + issue.title)
          .toLowerCase()
          .includes(v.trim().toLowerCase()),
      ) &&
      (!filter ||
        lane(issue, statesByIssue.get(key(issue))) === Number(filter)),
  );
  const next = sources.find((p) => batches[p]?.more && !batches[p]?.error);
  const failed = sources.filter((p) => batches[p]?.error);
  const waiting = pending || (loading && !repo && !queue);
  const failedAll =
    failed.length > 0 && failed.length === sources.length && !issues.length;
  function card(issue: Issue) {
    const runState = statesByIssue.get(key(issue)),
      laneIndex = lane(issue, runState);
    const link = (action: boolean) => ({
      to: "/issues/$number" as const,
      params: { number: String(issue.number) },
      search: {
        ...Object.fromEntries(q),
        issue: undefined,
        from: repo || "*",
        repo: issue.repo,
        view: queue ? "attention" : undefined,
        run: action && laneIndex !== 2 ? runState?.id : undefined,
        start: action && laneIndex === 2 ? "1" : undefined,
        tab: action && runState && laneIndex !== 2 ? "runs" : undefined,
      },
      onClick: (event: React.MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        remember({
          scope,
          term,
          filter,
          batches,
          scroll: window.scrollY,
        });
        window.scrollTo(0, 0);
      },
    });
    const action = [
      runState?.status === "approval"
        ? t("处理审批", "Review")
        : runState?.status === "review"
          ? t("查看证据", "Evidence")
          : t("查看原因", "Inspect"),
      t("查看运行", "View run"),
      runState ? t("再次运行", "Run again") : t("启动运行", "Start run"),
      runState ? t("查看结果", "Results") : t("查看议题", "View issue"),
    ][laneIndex];
    const hasFailed = ["failed", "interrupted", "rejected"].includes(
      runState?.status || "",
    );
    const Icon = hasFailed
      ? CircleX
      : !runState
        ? CircleDashed
        : laneIndex === 0
          ? Clock3
          : Activity;
    return (
      <article
        key={key(issue)}
        className={
          "bg-paper rounded-[10px] border shadow-xs px-3 py-3 hover:border-muted/50 relative grid items-center gap-2.5 " +
          (list ? "lg:grid-cols-[1fr_2fr_1fr_1fr]" : "min-h-[138px]")
        }
      >
        <div className="row hint !gap-1" title={issue.repo}>
          <BookMarked className="size-3.5" />
          <span className="truncate">{short(issue.repo)}</span> #{issue.number}
        </div>
        <Link
          {...link(false)}
          className="text-left font-semibold text-[14px] before:absolute before:inset-0"
        >
          {issue.title}
        </Link>
        <span
          className={
            "row !gap-1 text-xs justify-self-start rounded-md px-2 py-1 " +
            (hasFailed
              ? "text-bad bg-bad/5"
              : laneIndex === 0
                ? "text-warn bg-warn/5"
                : "bg-tone " + (runState ? colors[laneIndex] : "text-muted"))
          }
        >
          <Icon className="size-3.5" />
          {status(runState, t)}
        </span>
        <div className="row justify-between text-xs min-w-0">
          <span className="row !gap-1 text-muted min-w-0">
            <UserRound className="size-3.5" />
            <span className="truncate">{issue.users.join(", ") || "—"}</span>
          </span>
          <Link
            {...link(true)}
            className="row !gap-1 relative shrink-0 font-medium"
          >
            {action}
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </article>
    );
  }
  const gh = account.provider === "GitHub";
  return (
    <div className="space-y-3.5">
      <div className="row justify-between">
        <h1>{queue ? labels[0] : t("议题", "Issues")}</h1>
        {queue ? (
          <button className="btn" onClick={reload}>
            <RefreshCw />
            {t("刷新", "Refresh")}
          </button>
        ) : (
          <a
            className="primary"
            target="_blank"
            rel="noreferrer"
            href={
              "https://" +
              account.host +
              "/" +
              (repo
                ? repo + (gh ? "/issues/new" : "/-/issues/new")
                : gh
                  ? "issues"
                  : "dashboard/issues")
            }
          >
            <ExternalLink />
            {t(
              "在 " + account.provider + " 新建",
              "New on " + account.provider,
            )}
          </a>
        )}
      </div>
      <div className="row flex-wrap">
        {!queue && (
          <div className="row bg-tone p-1 rounded-lg !gap-0.5">
            {[Columns3, List].map((Icon, k) => (
              <button
                key={k}
                onClick={() => go({ list: k ? "1" : "" })}
                className={
                  "row !gap-1.5 px-2.5 py-1 rounded-md text-[13px] " +
                  (list === !!k ? "bg-paper shadow-xs" : "text-muted")
                }
              >
                <Icon className="size-3.5" />
                {k ? t("列表", "List") : t("看板", "Board")}
              </button>
            ))}
          </div>
        )}
        <label className="row md:ml-auto px-3 h-9 border rounded-lg shadow-xs text-muted w-full md:w-56">
          <Search />
          <input
            className="border-none shadow-none w-full bg-transparent p-0 text-[13px]"
            type="search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={t("搜索议题、编号或仓库", "Search loaded issues")}
          />
          {term && (
            <button aria-label="Clear" onClick={() => setTerm("")}>
              ×
            </button>
          )}
        </label>
        {!queue && (
          <>
            <button
              className="btn"
              aria-pressed={mine}
              onClick={() => go({ all: mine ? "1" : "" })}
            >
              {mine ? <SquareCheck /> : <Square />}
              {mine
                ? t("已指派给我", "Assigned to me")
                : t("所有人", "Everyone")}
            </button>
            <button
              className="btn"
              onClick={() => setFiltersVisible(!areFiltersVisible)}
            >
              <ListFilter />
              {filter ? labels[+filter] : t("筛选", "Filter")}
            </button>
          </>
        )}
      </div>
      {areFiltersVisible && !queue && (
        <div className="row flex-wrap justify-end">
          {["", ...labels].map((l, k) => (
            <button
              className="btn"
              key={l}
              onClick={() => {
                setFilter(k ? String(k - 1) : "");
                setFiltersVisible(false);
              }}
            >
              {l || t("全部", "All")}
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 && waiting && <Skeleton kind="line" />}
      {failed.map((p) => (
        <div
          role="alert"
          className="row flex-wrap text-bad border border-bad/30 bg-bad/5 p-4 rounded-xl"
          key={p}
        >
          {p} · {message(batches[p].error!, t)}{" "}
          {batches[p].issues.length > 0 &&
            t("保留上次结果", "Showing previous results")}
          <button className="btn" disabled={pending} onClick={() => load(p)}>
            {t("重试", "Retry")}
          </button>
        </div>
      ))}
      {failedAll && !pending ? null : !rows.length && waiting ? (
        <Skeleton kind={list ? "list" : "board"} />
      ) : !rows.length ? (
        <div className="p-10 text-center text-muted border border-dashed rounded-xl space-y-4">
          {failed.length
            ? t("部分数据不可用", "Some data unavailable")
            : term || search || filter
              ? t("已加载的议题中无匹配结果", "No matches in loaded issues")
              : queue
                ? t("暂无待处理事项", "Nothing needs attention")
                : !sources.length
                  ? t("没有可访问的仓库", "No accessible projects")
                  : mine
                    ? t("暂无指派给你的议题", "No assigned issues")
                    : t("暂无议题", "No issues")}
        </div>
      ) : list ? (
        <div className="space-y-2">{rows.map(card)}</div>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {labels.map((l, k) => {
            const Icon = icons[k],
              items = rows.filter(
                (issue) => lane(issue, statesByIssue.get(key(issue))) === k,
              );
            return (
              <section
                key={k}
                className="bg-wash rounded-xl px-2.5 pb-3 min-w-0"
              >
                <div className="row h-12 px-1 font-semibold gap-2.5">
                  <Icon className={colors[k]} />
                  {l}
                  <span className="hint px-2 py-1 rounded-md bg-line/60">
                    {items.length}
                  </span>
                  <button
                    className="ml-auto text-muted"
                    aria-label={t("仅显示", "Only ") + l}
                    onClick={() => {
                      setFilter(String(k));
                      go({ list: "1" });
                    }}
                  >
                    ···
                  </button>
                </div>
                <div className="space-y-2.5">
                  {items
                    .sort(
                      (a, b) =>
                        Number(
                          statesByIssue.get(key(b))?.status === "approval",
                        ) -
                        Number(
                          statesByIssue.get(key(a))?.status === "approval",
                        ),
                    )
                    .map(card)}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {!failedAll && (
        <footer className="row justify-between flex-wrap pt-1 hint">
          {!issues.length && waiting ? (
            <Skeleton kind="line" />
          ) : (
            t(
              "已加载 " + issues.length + " 条议题",
              "Loaded " + issues.length + " issues",
            )
          )}
          <div className="row">
            {next ? (
              <button
                className="btn text-ink"
                disabled={pending}
                onClick={() => load(next)}
              >
                <ChevronDown />
                {t("加载更多", "Load more")}
              </button>
            ) : more && !repo && !queue ? (
              <button className="btn" disabled={loading} onClick={moreProjects}>
                {t("更多项目", "More projects")}
              </button>
            ) : (
              <button className="btn" onClick={reload} disabled={pending}>
                <RefreshCw />
                {t("刷新", "Refresh")}
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}
