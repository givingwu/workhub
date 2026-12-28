import { type Run, type T } from "@/models/Workspace.model";
import { CheckCircle2, CircleX, Clock3 } from "lucide-react";
import { AttemptDetail, openAttempt } from "../AttemptDetail";
import { label, state, time } from "../execution.model";
export function Timeline({ r, t }: { r: Run; t: T }) {
  const trace = r.trace!;
  return (
    <div className="wrap-anywhere">
      <p className="hint pb-3">
        {trace.decisions.length} {t("轮决策", "decisions")} ·{" "}
        {trace.attempts.length} {t("次执行尝试", "execution attempts")}
      </p>
      {trace.decisions.map((d) => {
        const task = trace.assignments.find((a) => a.id === d.assignmentId);
        const attempts = trace.attempts.filter(
          (a) => a.assignmentId === task?.id && task,
        );
        const approval = r.approvals?.find((a) => a.id === d.approvalId);
        const bot = r.plan?.candidates.find((b) => b.id === task?.botId);
        const title = task
          ? bot
            ? bot.name + (task.botVersion ? " · v" + task.botVersion : "")
            : task.botId
              ? t("未记录", "Not recorded")
              : t("系统", "System")
          : "FlowAgent";
        const last = attempts.at(-1);
        const failed =
          last?.evidence.some((e) => !e.passed) ||
          ["failed", "cancelled", "interrupted"].includes(last?.status || "") ||
          ["rejected", "invalidated", "blocked"].includes(d.gate);
        const Icon = failed ? CircleX : d.ended ? CheckCircle2 : Clock3;
        return (
          <details key={d.id} className="border-t py-4 text-[13px]">
            <summary className="flex gap-3 items-start">
              <Icon
                className={
                  "mt-0.5 " +
                  (failed ? "text-bad" : d.ended ? "text-good" : "text-warn")
                }
              />
              <span className="min-w-0 grow space-y-1">
                <span className="row flex-wrap">
                  <span className="hint font-mono">
                    {String(d.cycle).padStart(2, "0")}
                  </span>
                  <strong>{label(task?.stepId || d.action, t)}</strong> ·{" "}
                  {title}
                  <span className="ml-auto hint">
                    {last
                      ? "#" +
                        last.number +
                        " · " +
                        (last.evidence.some((e) => !e.passed)
                          ? t("检查失败", "Check failed")
                          : state(last.status, t))
                      : approval
                        ? state(approval.status, t)
                        : task
                          ? t("未执行", "Not executed")
                          : state(d.gate, t)}
                  </span>
                </span>
                <span className="block font-normal text-muted line-clamp-2">
                  {d.reason}
                </span>
              </span>
            </summary>
            <div className="mt-3 pl-1 sm:pl-7 space-y-3">
              <p className="hint">
                FlowAgent · {time(d.at)}
                {d.ended ? " → " + time(d.ended) : ""}
              </p>
              <p>
                {d.reason || t("未记录公开依据", "Public reason not recorded")}
              </p>
              {task?.botId && (
                <div className="bg-wash rounded-lg p-3 space-y-2 wrap-anywhere">
                  <p className="font-medium">
                    {t("执行者", "Assigned Bot")} · {title}
                  </p>
                  <p className="hint">{task.botId}</p>
                  {!!d.stack?.length && (
                    <p className="hint">
                      {t("基准仓库特征", "Repository indicators")} ·{" "}
                      {d.stack.join(" · ")}
                    </p>
                  )}
                  {!!d.references?.length && (
                    <div className="space-y-1">
                      <b>
                        {t("分派时的检查证据", "Check evidence at dispatch")}
                      </b>
                      {d.references.map((ref) => (
                        <button
                          type="button"
                          className="block text-xs text-left underline underline-offset-2 wrap-anywhere"
                          key={ref.evidenceId}
                          onClick={() => openAttempt(ref.attemptId)}
                        >
                          <span
                            className={ref.passed ? "text-good" : "text-bad"}
                          >
                            {ref.passed
                              ? t("通过", "Passed")
                              : t("失败", "Failed")}
                          </span>{" "}
                          · {ref.evidenceId}{" "}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {task && (
                <p>
                  <b>{t("任务", "Task")}</b> ·{" "}
                  {task.task || t("未记录", "Not recorded")}
                </p>
              )}
              {approval && (
                <p>
                  {t("审批", "Approval")} · {state(approval.status, t)}{" "}
                  {approval.decisionAt && time(approval.decisionAt)}{" "}
                  {approval.comment}
                  <span className="block hint">{approval.id}</span>
                </p>
              )}
              {d.tree && (
                <p className="hint">
                  {t("观察快照", "Observed snapshot")} · {d.tree}
                </p>
              )}
              {attempts.map((a) => (
                <AttemptDetail key={a.id} {...{ a, r, t }} />
              ))}
            </div>
          </details>
        );
      })}
      {trace.attempts
        .filter((a) => !a.assignmentId)
        .map((a) => (
          <AttemptDetail key={a.id} {...{ a, r, t }} />
        ))}
    </div>
  );
}
