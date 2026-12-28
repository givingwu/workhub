import { Timeline } from "@/components/Execution";
import { Skeleton } from "@/components/Skeleton";
import type { Go } from "@/contexts/Workspace.context";
import { message, status } from "@/locales/workspace";
import { type Run, type T, active } from "@/models/Workspace.model";
import { CheckCircle2, CircleDashed, Clock3, ShieldAlert } from "lucide-react";
import type { RunAction } from "../../hooks/runActions.hook";
import ApprovalActions from "../ApprovalActions";
import IssueBody from "../IssueBody";
import RunAssessment from "../RunAssessment";
import RunChanges from "../RunChanges";
import RunSnapshot from "../RunSnapshot";

const time = (at: string) => new Date(at).toLocaleString();
type Props = {
  selectedRun: Run;
  t: T;
  go: Go;
  busy: boolean;
  acting: boolean;
  act: RunAction;
  demo: boolean;
};
export default function RunDetails({
  selectedRun,
  t,
  go,
  busy,
  acting,
  act,
  demo,
}: Props) {
  const pendingId = selectedRun.approvals?.find(
    (a) => a.status === "pending",
  )?.id;
  const proposedId =
    pendingId &&
    selectedRun.trace?.decisions.find((d) => d.approvalId === pendingId)
      ?.assignmentId;
  const proposed = proposedId
    ? selectedRun.trace?.assignments.find((a) => a.id === proposedId)
    : undefined;
  const check = selectedRun.events.findLast(
    (e) => e.step === "check" && e.tree === selectedRun.tree,
  );
  return (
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
          {!selectedRun.flowId && <pre>git apply --index change.patch</pre>}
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
            key={JSON.stringify([selectedRun.id, selectedRun.pending.digest])}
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
                onClick={() => go({ tab: "acceptance", run: selectedRun.id })}
              >
                {t("验收报告", "Acceptance report")}
              </button>
              <button
                className="btn"
                onClick={() => go({ tab: "delivery", run: selectedRun.id })}
              >
                {selectedRun.delivery?.url
                  ? t("查看草稿", "View draft")
                  : t("交付详情", "Delivery details")}
              </button>
            </div>
            {selectedRun.outcome && (
              <p
                className={
                  selectedRun.outcome === "pass" ? "text-good" : "text-warn"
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
                      {t("模拟通过", "Simulated pass")} · {check.tests[k]}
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
                <summary className={check.pass ? "text-good" : "text-bad"}>
                  {t("差异格式检查", "Diff format check")} ·{" "}
                  {check.pass ? t("通过", "Passed") : t("失败", "Failed")}
                </summary>
                <pre>
                  {check.summary} · {check.tree}
                </pre>
              </details>
            )}
            {selectedRun.diff && (
              <button className="btn" onClick={() => go({ tab: "changes" })}>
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
                          e.step[0].toUpperCase() + e.step.slice(1) + " Bot"
                        : "System · " + e.step}
                    <span className="ml-auto hint">{time(e.at)}</span>
                  </summary>
                  <p className="my-3 whitespace-pre-wrap">{e.summary}</p>
                  <p className="hint">
                    {e.ms != null && Math.round(e.ms / 100) / 10 + "s · "}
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
  );
}
