import DraftDelivery from "../../components/DraftDelivery";
import { isDelivering } from "../../utils/delivery.util";
import RunReport from "../../components/RunReport";
import { Skeleton } from "@/components/Skeleton";
import { Timeline } from "@/components/Execution";
import { useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  Play,
  CheckCircle2,
  Clock3,
  ShieldAlert,
  Download,
  CircleDashed,
} from "lucide-react";
import { message, status } from "@/locales/workspace";
import {
  type T,
  type Run,
  type Api,
  active,
  key,
} from "@/models/Workspace.model";
import type { Go } from "@/contexts/Workspace.context";
import { useQuery } from "@tanstack/react-query";
import { issueOptions } from "@/services/Workspace.service";
import IssueStatus from "../../components/IssueStatus";
import IssueBody from "../../components/IssueBody";
import RunChanges from "../../components/RunChanges";
import RunSnapshot from "../../components/RunSnapshot";
import StartRunDrawer from "../../components/StartRunDrawer";
import RunAssessment from "../../components/RunAssessment";
import ApprovalActions from "../../components/ApprovalActions";

type Props = {
  owner: string;
  api: Api;
  t: T;
  q: URLSearchParams;
  go: Go;
  repo: string;
  number: number;
  changed: () => void;
  demo: boolean;
};

const time = (at: string) => new Date(at).toLocaleString();
export default function Detail({
  api,
  t,
  q,
  go,
  repo,
  number,
  changed,
  demo,
  owner,
}: Props) {
  const {
    data,
    error: readError,
    isFetching: retrying,
    refetch,
  } = useQuery({
    ...issueOptions(owner, repo, number),
    refetchInterval: (query) =>
      query.state.data?.history[0]?.status === "running" ||
      query.state.data?.history.some(isDelivering)
        ? query.state.error
          ? 8000
          : 12000
        : false,
  });
  const loadError = readError
    ? ["TimeoutError", "TypeError"].includes(readError.name)
      ? readError.name
      : readError.message || "UNKNOWN"
    : "";
  const [error, fail] = useState(""),
    [acting, lock] = useState(false);
  const busy = acting || !!loadError || (retrying && !!data);
  const tab = q.get("tab") || "overview",
    id = q.get("run"),
    latest = data?.history[0],
    selectedRun = id ? data?.history.find((run) => run.id === id) : latest;
  const tabs = [
    { id: "overview", label: t("概览", "Overview") },
    { id: "runs", label: "Workflow Runs · " + (data?.history.length ?? 0) },
    { id: "changes", label: t("变更", "Changes") },
    { id: "acceptance", label: t("验收", "Acceptance") },
    { id: "delivery", label: t("交付", "Delivery") },
  ];
  const pendingId = selectedRun?.approvals?.find(
    (a) => a.status === "pending",
  )?.id;
  const proposedId =
    pendingId &&
    selectedRun?.trace?.decisions.find((d) => d.approvalId === pendingId)
      ?.assignmentId;
  const proposed = proposedId
    ? selectedRun?.trace?.assignments.find((a) => a.id === proposedId)
    : undefined;
  const target = { repo, number };
  const back = () =>
    go({
      repo: q.get("from") === "*" ? "" : q.get("from") || repo,
      from: "",
      issue: "",
      tab: "",
      run: "",
      start: "",
    });

  const open = (run: Run) => {
    go({ run: run.id, tab: "runs", start: "" }, true);
    changed();
    void refetch();
  };
  async function act(
    action:
      | "stop"
      | "seen"
      | "reject"
      | "approve"
      | { criterionId: string; outcome: "pass" | "fail"; reason: string },
    comment?: string,
  ) {
    if (busy || !selectedRun) return;
    lock(true);
    fail("");
    try {
      const input = {
        ...target,
        id: selectedRun.id,
        revision: selectedRun.revision,
      };
      if (typeof action === "object") {
        if (!selectedRun.snapshot) throw Error("STALE");
        await api.accept({
          ...input,
          ...action,
          snapshot: selectedRun.snapshot,
        });
      } else if (action === "approve" || action === "reject") {
        if (!selectedRun.pending) throw Error("STALE");
        await api[action]({
          ...input,
          token: selectedRun.pending.digest,
          ...(action === "reject" ? { comment } : {}),
        });
      } else await api[action](input);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      void refetch();
      changed();
      lock(false);
    }
  }
  const rerun = () => go({ start: "1" });
  const issue = data?.issue;
  const check = selectedRun?.events.findLast(
    (e) => e.step === "check" && e.tree === selectedRun.tree,
  );
  return (
    <>
      <div className="row text-muted">
        <button className="row shrink-0 hover:text-ink" onClick={back}>
          <ArrowLeft />
          {t("返回", "Back")}
        </button>
        <span aria-hidden="true">/</span>
        <span className="truncate">{repo}</span>
        <span className="shrink-0">#{number}</span>
      </div>
      {retrying && !!data && !loadError && <Skeleton kind="line" />}
      <IssueStatus
        t={t}
        overview={tab === "overview"}
        error={loadError}
        cached={!!data}
        retrying={retrying}
        retry={() => {
          void refetch();
        }}
      />
      {error && (
        <p role="alert" className="text-bad">
          {message(error, t)}{" "}
          <button
            className="btn"
            onClick={() => {
              fail("");
              void refetch();
            }}
          >
            {t("重试", "Retry")}
          </button>
        </p>
      )}
      {selectedRun?.diffUnavailable && (
        <div className="panel text-bad" role="alert">
          {t(
            "无法读取工作树差异，请检查本机仓库。",
            "Worktree diff unavailable. Check the local checkout.",
          )}{" "}
          <button
            className="btn"
            onClick={() => void refetch()}
            disabled={retrying}
          >
            {t("重试", "Retry")}
          </button>
        </div>
      )}
      {data && issue && (
        <>
          <div className="row flex-wrap">
            <h1 className="mr-auto">{issue.title}</h1>
            <span className="text-good text-xs">
              {issue.closed ? t("已关闭", "Closed") : t("开放", "Open")}
            </span>
            <a
              className="btn"
              target="_blank"
              rel="noreferrer"
              href={issue.url}
            >
              <ExternalLink />
              {t("原始议题", "Source")}
            </a>
            {active(latest) ? (
              <button className="primary" onClick={() => open(latest!)}>
                {t("查看运行", "View run")}
              </button>
            ) : (
              !issue.closed && (
                <button className="primary" disabled={busy} onClick={rerun}>
                  <Play />
                  {latest
                    ? t("再次运行", "Run again")
                    : t("启动运行", "Start run")}
                </button>
              )
            )}
          </div>
          <div className="row flex-wrap bg-tone rounded-lg w-fit p-1 text-[13px]">
            {tabs.map(({ id, label }) => (
              <button
                key={id}
                aria-current={tab === id ? "page" : undefined}
                className={
                  "px-3 py-1.5 rounded-md " +
                  (tab === id ? "bg-paper shadow-xs" : "text-muted")
                }
                onClick={() =>
                  go({
                    tab: id,
                    run:
                      id === "overview" || id === "runs"
                        ? ""
                        : (selectedRun?.id ?? ""),
                  })
                }
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "overview" ? (
            <div className="grid lg:grid-cols-[2fr_1fr] gap-5">
              <section className="panel">
                <IssueBody
                  heading={t("议题原文", "Description")}
                  issue={issue}
                  t={t}
                />
              </section>
              <aside className="panel">
                <h2>{t("议题信息", "Issue details")}</h2>
                <p>{key(issue)}</p>
                <p>{issue.users.join(", ") || "—"}</p>
                <p>{status(latest, t)}</p>
                {latest && (
                  <button className="btn" onClick={() => open(latest)}>
                    {t("最近运行", "Latest run")} · {latest.id.slice(0, 8)}
                  </button>
                )}
              </aside>
            </div>
          ) : !data.history.length ? (
            <section className="panel">{t("暂无运行", "No runs yet")}</section>
          ) : tab === "runs" && !id ? (
            <div className="panel">
              {data.history.map((v) => (
                <button
                  key={v.id}
                  onClick={() => go({ run: v.id })}
                  className="nav flex-wrap border-b py-3"
                >
                  {v.id.slice(0, 8)} · {v.workflow} · {v.step}{" "}
                  <span className="ml-auto">
                    {status(v, t)} · {time(v.started)}
                  </span>
                </button>
              ))}
            </div>
          ) : !data.history.length ? (
            <p className="hint">
              {t("此议题暂无运行记录。", "No runs yet for this issue.")}
            </p>
          ) : !selectedRun ? (
            <p>{message("ACCESS", t)}</p>
          ) : ["changes", "acceptance", "delivery"].includes(tab) ? (
            <section className="space-y-3 min-w-0">
              <div className="row flex-wrap">
                <select
                  aria-label="Run"
                  className="max-w-full text-[13px]"
                  value={selectedRun.id}
                  onChange={(e) => go({ run: e.target.value })}
                >
                  {data.history.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id.slice(0, 8)} · {time(v.started)}
                    </option>
                  ))}
                </select>
                {tab === "changes" && selectedRun.diff && (
                  <>
                    <a
                      className="btn ml-2"
                      download={selectedRun.id + ".diff"}
                      href={
                        "data:text/plain;charset=utf-8," +
                        encodeURIComponent(selectedRun.diff)
                      }
                    >
                      <Download />
                      Diff
                    </a>
                  </>
                )}
              </div>
              {tab === "changes" ? (
                <RunChanges r={selectedRun} t={t} key={selectedRun.id} />
              ) : tab === "delivery" ? (
                <DraftDelivery run={selectedRun} t={t} />
              ) : (
                <RunReport run={selectedRun} t={t} key={selectedRun.id} />
              )}
            </section>
          ) : (
            <>
              <div className="row flex-wrap">
                <b>
                  Run {selectedRun.id.slice(0, 8)} · {status(selectedRun, t)}
                </b>
                <span className="hint">
                  {time(selectedRun.started)}{" "}
                  {selectedRun.ended && " – " + time(selectedRun.ended)}
                </span>
                {selectedRun.source && (
                  <button
                    className="hint"
                    onClick={() => go({ run: selectedRun.source! })}
                  >
                    ↖ {selectedRun.source.slice(0, 8)}
                  </button>
                )}
                {active(selectedRun) ? (
                  <button
                    disabled={busy || selectedRun.engineStatus === "cancelling"}
                    className="btn ml-auto"
                    onClick={() => act("stop")}
                  >
                    {selectedRun.engineStatus === "cancelling"
                      ? t("停止中", "Stopping")
                      : t("停止", "Stop")}
                  </button>
                ) : (
                  !selectedRun.seen && (
                    <button
                      className="btn ml-auto"
                      disabled={busy}
                      onClick={() => act("seen")}
                    >
                      {t("标记已查看", "Mark viewed")}
                    </button>
                  )
                )}
              </div>
              {selectedRun.error && (
                <p className="text-bad">{message(selectedRun.error, t)}</p>
              )}
              {acting && <Skeleton kind="line" />}
              {selectedRun.pending && (
                <section className="panel !border-warn/40">
                  <h2 className="row text-warn">
                    <ShieldAlert />
                    {selectedRun.flowId
                      ? t("审批执行步骤", "Approve step") +
                        " · " +
                        selectedRun.pending.step
                      : t("批准应用补丁？", "Apply this patch?")}
                  </h2>
                  {proposed?.botId && (
                    <p className="wrap-anywhere font-medium">
                      {t("拟执行", "Proposed Bot")} ·{" "}
                      {
                        selectedRun.plan?.candidates.find(
                          (b) => b.id === proposed.botId,
                        )?.name
                      }{" "}
                      {proposed.botVersion && "v" + proposed.botVersion} ·{" "}
                      {proposed.botId}
                    </p>
                  )}
                  <p>{selectedRun.events.at(-1)?.summary}</p>
                  {!selectedRun.flowId && (
                    <pre>git apply --index change.patch</pre>
                  )}
                  <p className="hint">
                    runs/{selectedRun.flowId || selectedRun.id}/worktree · rev{" "}
                    {selectedRun.revision} · {selectedRun.pending.tree}
                  </p>
                  {selectedRun.flowId && (
                    <pre className="max-h-72 overflow-auto">
                      {selectedRun.pending.patch}
                    </pre>
                  )}
                  {selectedRun.flowId && (
                    <p className="hint">
                      {t(
                        "本次审批授权下一步操作，尚未生成该步补丁。",
                        "Approval authorizes the next step. Its patch does not yet exist.",
                      )}
                    </p>
                  )}
                  <p>
                    {t(
                      "授权仅限本次操作。拒绝后不会执行此步骤。",
                      "One operation only. Decline to skip execution.",
                    )}
                  </p>
                  <ApprovalActions
                    key={JSON.stringify([
                      selectedRun.id,
                      selectedRun.pending.digest,
                    ])}
                    t={t}
                    busy={busy}
                    unavailable={!!selectedRun.diffUnavailable}
                    reject={(comment) => act("reject", comment)}
                    approve={() => act("approve")}
                  />
                  {(!selectedRun.flowId || selectedRun.diff) && (
                    <details open>
                      <summary className="py-2 text-[13px] font-semibold">
                        {selectedRun.flowId
                          ? t(
                              "当前工作树差异 · 已应用",
                              "Current worktree diff · already applied",
                            )
                          : t("待审批补丁", "Proposed patch")}
                      </summary>
                      <p className="hint mb-3">
                        {t(
                          "审阅标记仅保存在此浏览器，不会批准操作。",
                          "Viewed marks are local to this browser and never grant approval.",
                        )}
                      </p>
                      <div className="max-h-[74dvh] overflow-auto">
                        <RunChanges
                          r={selectedRun}
                          t={t}
                          patch={!selectedRun.flowId}
                          key={selectedRun.id}
                        />
                      </div>
                    </details>
                  )}
                </section>
              )}
              <div className="grid lg:grid-cols-[2fr_1fr] gap-4 items-start">
                <aside className="space-y-4 min-w-0 lg:col-start-2 lg:row-start-1">
                  <details className="panel">
                    <summary>{t("工作流快照", "Workflow snapshot")}</summary>
                    <p>{selectedRun.flowId}</p>
                    <RunSnapshot r={selectedRun} t={t} />
                    <p>{selectedRun.issue.title}</p>
                    <IssueBody issue={selectedRun.issue} t={t} />
                    <p>{selectedRun.notes}</p>
                  </details>
                  <section className="panel">
                    <h2>{t("验收证据", "Evidence")}</h2>
                    <div className="row flex-wrap">
                      <button
                        className="btn"
                        onClick={() =>
                          go({ tab: "acceptance", run: selectedRun.id })
                        }
                      >
                        {t("验收报告", "Acceptance report")}
                      </button>
                      <button
                        className="btn"
                        onClick={() =>
                          go({ tab: "delivery", run: selectedRun.id })
                        }
                      >
                        {selectedRun.delivery?.url
                          ? t("查看草稿", "View draft")
                          : t("交付详情", "Delivery details")}
                      </button>
                    </div>
                    {selectedRun.outcome && (
                      <p
                        className={
                          selectedRun.outcome === "pass"
                            ? "text-good"
                            : "text-warn"
                        }
                      >
                        {selectedRun.outcome === "pass"
                          ? t("验收通过", "Passed")
                          : selectedRun.outcome === "fail"
                            ? t("未通过", "Failed")
                            : t("待复核", "Review required")}{" "}
                        ·{" "}
                        {selectedRun.freshness === "current"
                          ? t("证据与当前快照一致", "Current evidence")
                          : selectedRun.freshness === "changed"
                            ? t("工作树已变化", "Worktree changed")
                            : selectedRun.freshness}
                      </p>
                    )}
                    {selectedRun.criteria.map((c, k) => (
                      <div key={k}>
                        <p>{c}</p>
                        <div className="text-xs">
                          {selectedRun.assessments?.[k] ? (
                            <RunAssessment
                              item={selectedRun.assessments[k]}
                              t={t}
                              canAccept={
                                !!selectedRun.snapshot &&
                                selectedRun.status === "review" &&
                                selectedRun.freshness !== "changed" &&
                                selectedRun.freshness !== "unknown"
                              }
                              busy={busy}
                              record={(outcome, reason) =>
                                act({
                                  criterionId: "AC-" + (k + 1),
                                  outcome,
                                  reason,
                                })
                              }
                            />
                          ) : demo && check?.tests?.[k] ? (
                            <span className="text-good">
                              {t("模拟通过", "Simulated pass")} ·{" "}
                              {check.tests[k]}
                            </span>
                          ) : (
                            <span className="text-warn">
                              {t("未验证", "Unverified")}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                    {check && (
                      <details>
                        <summary
                          className={check.pass ? "text-good" : "text-bad"}
                        >
                          {t("差异格式检查", "Diff format check")} ·{" "}
                          {check.pass
                            ? t("通过", "Passed")
                            : t("失败", "Failed")}
                        </summary>
                        <pre>
                          {check.summary} · {check.tree}
                        </pre>
                      </details>
                    )}
                    {selectedRun.diff && (
                      <button
                        className="btn"
                        onClick={() => go({ tab: "changes" })}
                      >
                        {t("查看变更", "Changes")}
                      </button>
                    )}
                  </section>
                </aside>
                <section className="panel">
                  <h2>{t("执行时间线", "Timeline")} · ReAct</h2>
                  {selectedRun.trace ? (
                    <Timeline r={selectedRun} t={t} />
                  ) : (
                    <>
                      {selectedRun.approvals?.map((a) => (
                        <div key={a.id} className="hint">
                          {t("审批", "Approval")} · {a.stepId} ·{" "}
                          {a.status === "approved"
                            ? t("已批准", "Approved")
                            : a.status === "pending"
                              ? t("待批准", "Pending")
                              : a.status}{" "}
                          {a.decisionAt && time(a.decisionAt)}
                        </div>
                      ))}
                      {selectedRun.events.map((e, k) => (
                        <details className="border-t pt-4" key={k}>
                          <summary className="row">
                            {e.pass === false ? (
                              <CircleDashed className="text-bad" />
                            ) : (
                              <CheckCircle2 className="text-good" />
                            )}
                            <span className="font-mono hint">
                              {String(k + 1).padStart(2, "0")}
                            </span>
                            {e.step === "decide"
                              ? "FlowAgent"
                              : e.step in selectedRun.bots
                                ? selectedRun.names?.[e.step] ||
                                  e.step[0].toUpperCase() +
                                    e.step.slice(1) +
                                    " Bot"
                                : "System · " + e.step}
                            <span className="ml-auto hint">{time(e.at)}</span>
                          </summary>
                          <p className="my-3 whitespace-pre-wrap">
                            {e.summary}
                          </p>
                          <p className="hint">
                            {e.ms != null &&
                              Math.round(e.ms / 100) / 10 + "s · "}
                            {e.tree}
                          </p>
                          {e.patch && <pre>{e.patch}</pre>}
                        </details>
                      ))}
                    </>
                  )}
                  {active(selectedRun) && (
                    <div className="row text-info">
                      <Clock3 />
                      {status(selectedRun, t)}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
          {q.has("start") && !active(latest) && !issue.closed && (
            <StartRunDrawer
              owner={owner}
              additionalBotIds={data.additionalBotIds}
              configured={data.suggested}
              {...{ issue, t, api, demo }}
              close={() => go({ start: "" }, true)}
              created={open}
            />
          )}
        </>
      )}
    </>
  );
}
