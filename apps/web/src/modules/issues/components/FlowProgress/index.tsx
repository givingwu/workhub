import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "@/contexts/Workspace.context";
import { key, type State, type Run, type T } from "@/models/Workspace.model";
import { issueOptions } from "@/services/Workspace.service";
import { role, roles } from "../../locales/factory";
import { isDelivering } from "../../utils/delivery.util";

function nextStep(run: Run, t: T) {
  if (run.delivery?.status === "draft")
    return t("草稿已创建，等待审阅", "Draft ready for review");
  if (isDelivering(run)) return t("正在交付草稿", "Delivering draft");
  if (run.delivery?.reason) return run.delivery.reason;
  if (run.status === "approval") return t("等待授权", "Awaiting authorization");
  if (run.status !== "running")
    return run.outcome === "pass"
      ? t("验收通过", "Acceptance passed")
      : run.report?.find((r) => r.result !== "pass")?.reason ||
          t("运行结束，查看记录", "Ended · inspect log");
  const attempt = run.trace?.attempts.at(-1);
  if (attempt?.status !== "running")
    return t("FlowAgent 评估本轮结果", "FlowAgent evaluates the result");
  if (attempt.stepId === "fix") return t("复测改动", "Retest changes");
  if (attempt.stepId === "verify")
    return t("根据检查结果安排修复或复审", "Repair or review based on results");
  return t("由 FlowAgent 根据反馈调整分派", "FlowAgent adapts to feedback");
}

export default function FlowProgress({ states }: { states: State[] }) {
  const {
    detail: { owner, t },
    board: { go },
  } = useWorkspace();
  const [id, select] = useState("");
  const selected =
    states.find((s) => s.id === id) ??
    states.find((s) => s.status === "running") ??
    states[0];
  const { data, isError, isPaused } = useQuery({
    ...issueOptions(owner, selected.repo, selected.number),
    refetchInterval: (query) => {
      const current = query.state.data?.history.find(
        (r) => r.id === selected.id,
      );
      return !current || current.status === "running" || isDelivering(current)
        ? 5000
        : false;
    },
    refetchOnReconnect: "always",
  });
  const run = data?.history.find((r) => r.id === selected.id);
  const trace = run?.trace;
  const decision = trace?.decisions.at(-1);
  const active = trace?.attempts.findLast((a) => a.status === "running");
  const actor = active
    ? active.stepId === "verify"
      ? "Runner"
      : (run?.assignedBot ?? active.stepId)
    : "FlowAgent";
  const labels: Record<string, string> = {
    succeeded: t("步骤完成", "Step completed"),
    running: t("执行中", "Running"),
    failed: t("步骤失败", "Failed"),
    cancelled: t("已取消", "Cancelled"),
    interrupted: t("已中断", "Interrupted"),
  };
  const live = run?.status === "running" && !isError && !isPaused;
  return (
    <section
      className="rounded-xl border bg-tone/75 p-4 space-y-3 min-w-0 [overflow-wrap:anywhere]"
      aria-label={t("运行进展", "Run progress")}
    >
      <div className="row flex-wrap gap-2">
        <strong
          className={
            live ? "text-emerald-600 dark:text-emerald-400" : "text-muted"
          }
        >
          {isError || isPaused
            ? t("连接中断 · 上次记录", "Offline · last record")
            : !run
              ? t("同步中", "Syncing")
              : live
                ? t("实时", "Live") + " · " + actor
                : t("运行记录", "Run history")}
        </strong>
        <select
          className="max-w-full min-w-0 ml-auto bg-transparent text-sm"
          aria-label={t("选择运行", "Select run")}
          value={selected.id}
          onChange={(e) => select(e.target.value)}
        >
          {states.map((s) => (
            <option key={s.id} value={s.id}>
              {key(s)} · {new Date(s.started).toLocaleString()}
            </option>
          ))}
        </select>
      </div>
      {run && (
        <>
          <button
            className="font-semibold text-left hover:underline"
            onClick={() =>
              go({
                view: "factory",
                repo: selected.repo,
                issue: String(selected.number),
                run: run.id,
                tab: "runs",
              })
            }
          >
            {data?.issue.title} ↗
          </button>
          <div className="grid gap-3 md:grid-cols-[1fr_1.5fr_1fr] text-sm">
            <div>
              <p className="hint">{t("本轮目标", "Assignment")}</p>
              <p className="line-clamp-4">
                {trace?.assignments.at(-1)?.task || data?.issue.title}
              </p>
            </div>
            <div>
              <p className="hint">{t("调度理由", "Decision")}</p>
              <p className="line-clamp-4">{decision?.reason ?? "—"}</p>
            </div>
            <div>
              <p className="hint">
                {t("阻塞与下一步", "Blockers and next step")}
              </p>
              {nextStep(run, t)}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {trace?.team?.map((m) => (
              <span
                className="hint rounded border px-2 py-1"
                key={m.id}
                title={m.responsibility + " · " + m.tools.join(", ")}
              >
                {run.plan?.candidates.find((c) => c.id === m.template)?.name ??
                  m.template}{" "}
                · {m.id.slice(7, 13)} ·{" "}
                {m.released ? t("已释放", "Released") : t("在组", "Assigned")}
              </span>
            ))}
          </div>
          {trace?.attempts.map((a) => {
            const assignment = trace.assignments.find(
              (item) => item.id === a.assignmentId,
            );
            const d = trace.decisions.find(
              (item) => item.id === assignment?.decisionId,
            );
            return (
              <details key={a.id} className="border-t pt-2 text-sm">
                <summary className="cursor-pointer">
                  {d?.cycle} ·{" "}
                  {d?.action === "check:supplement"
                    ? t("补充证据", "Supplement evidence")
                    : (roles(t)[role({ step: a.stepId })]?.[1] ??
                      a.stepId)}{" "}
                  {assignment?.memberId?.slice(7, 13)} ·{" "}
                  {labels[a.status] ?? a.status}{" "}
                  {a.evidence.length > 0 && (
                    <>
                      {" "}
                      · {t("检查通过", "Checks passed")}{" "}
                      {a.evidence.filter((e) => e.passed).length}/
                      {a.evidence.length}
                    </>
                  )}
                </summary>
                <p className="my-2">{assignment?.task}</p>
                <p>{d?.reason}</p>
                <p className="hint">
                  {run.id} / {a.assignmentId} / {a.id}
                </p>
                <pre className="max-h-64 overflow-auto text-xs whitespace-pre-wrap">
                  {[
                    ...a.logs.map((l) => [l.at, l.type, l.detail].join(" ")),
                    ...a.evidence.map((e) =>
                      [
                        e.id,
                        e.criterionId,
                        e.passed ? "PASS" : "FAIL",
                        e.output,
                      ].join(" "),
                    ),
                    a.patch || a.summary,
                    a.error,
                  ]
                    .filter(Boolean)
                    .join("\n")}
                </pre>
              </details>
            );
          })}
        </>
      )}
    </section>
  );
}
