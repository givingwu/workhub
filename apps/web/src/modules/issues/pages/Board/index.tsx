import { Skeleton } from "@/components/Skeleton";
import type { Go } from "@/contexts/Workspace.context";
import { message } from "@/locales/workspace";
import {
  key,
  lane,
  type Account,
  type Api,
  type Issue,
  type State,
  type T,
} from "@/models/Workspace.model";
import {
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  Columns3,
  ExternalLink,
  List,
  ListFilter,
  LoaderCircle,
  RefreshCw,
  Search,
  Square,
  SquareCheck,
} from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { useIssueBatches, type Batch } from "../../hooks/issue-batches.hook";

import IssueCard from "../../components/IssueCard";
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
    queue ? t("需要你", "Needs You") : t("待处理", "Needs attention"),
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
  if (queue)
    rows.sort(
      (a, b) =>
        Number(statesByIssue.get(key(b))?.status === "approval") -
        Number(statesByIssue.get(key(a))?.status === "approval"),
    );
  const next = sources.find((p) => batches[p]?.more && !batches[p]?.error);
  const failed = sources.filter((p) => batches[p]?.error);
  const waiting = pending || (loading && !repo && !queue);
  const initialLoad =
    waiting &&
    !sources.some(
      (source) => batches[source]?.page || batches[source]?.issues.length,
    );
  const failedAll =
    failed.length > 0 && failed.length === sources.length && !issues.length;
  function rememberBoard() {
    remember({ scope, term, filter, batches, scroll: window.scrollY });
    window.scrollTo(0, 0);
  }
  function card(issue: Issue) {
    return (
      <IssueCard
        key={key(issue)}
        {...{ issue, t, q, repo, queue, list }}
        runState={statesByIssue.get(key(issue))}
        onNavigate={rememberBoard}
      />
    );
  }
  const gh = account.provider === "GitHub";
  return (
    <div className="space-y-3.5">
      <div className="row justify-between">
        <h1>{queue ? labels[0] : t("议题", "Issues")}</h1>
        {queue ? (
          <button className="btn" onClick={reload} disabled={pending}>
            <RefreshCw
              className={waiting ? "motion-safe:animate-spin" : undefined}
            />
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
      {queue && (
        <div className="row flex-wrap rounded-xl border border-orange-500/30 bg-orange-500/10 p-4 text-warn">
          <CircleAlert />{" "}
          <strong>
            {todo.filter((s) => s.status === "approval").length}{" "}
            {t("项待审批", "awaiting approval")}
          </strong>
          <span className="text-ink">
            {todo.filter((s) => s.status !== "approval").length}{" "}
            {t("项结果待查看", "results to inspect")}
          </span>
          <button
            className="btn ml-auto text-ink"
            onClick={() => go({ view: "live", repo: "" })}
          >
            {t("实时工作台", "Live Workspace")}
          </button>
        </div>
      )}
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
      {failedAll && !pending ? null : !rows.length && initialLoad ? (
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
          {initialLoad ? (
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
                <RefreshCw
                  className={waiting ? "motion-safe:animate-spin" : undefined}
                />
                {t("刷新", "Refresh")}
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}
