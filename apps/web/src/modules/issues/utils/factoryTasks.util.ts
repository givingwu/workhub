import type { Run, T } from "@/models/Workspace.model";
import { role, roles } from "../locales/factory";

export type FactoryTask = {
  id: string;
  step: string;
  title: string;
  bot: string;
  index: number;
  note: string;
  stage: number;
};

export function factoryTasks(run: Run, t: T): FactoryTask[] {
  const team = roles(t);
  const trace = run.trace;
  function actor(step: string, id?: string | null) {
    const bot = run.plan?.candidates.find((b) => b.id === id);
    const index = role({ step: bot?.role || step });
    return {
      index,
      bot: bot?.name || run.names?.[step] || id || team[index][0],
    };
  }
  const runningStage = (step: string) => (role({ step }) >= 3 ? 2 : 1);
  if (trace?.assignments.length) {
    const attempts = new Map(trace.attempts.map((a) => [a.id, a]));
    const decisions = new Map(trace.decisions.map((d) => [d.assignmentId, d]));
    const approvals = new Set(
      run.approvals?.filter((a) => a.status === "pending").map((a) => a.id),
    );
    return trace.assignments.map((a) => {
      const attempt = attempts.get(a.attemptIds.at(-1) ?? "");
      const decision = decisions.get(a.id);
      const pending =
        decision?.approvalId && approvals.has(decision.approvalId);
      const stage = pending
        ? 3
        : !attempt
          ? 0
          : attempt.status === "succeeded"
            ? 4
            : attempt.status === "running" && run.status === "running"
              ? runningStage(a.stepId)
              : 3;
      return {
        id: a.id,
        step: a.stepId,
        title: a.task || a.stepId,
        ...actor(a.stepId, a.botId),
        note:
          attempt?.error ||
          attempt?.summary ||
          decision?.reason ||
          attempt?.status ||
          "",
        stage,
      };
    });
  }
  // Older runners record observations without an assignment graph.
  const tasks = run.events.map((event, i) => {
    const current = i === run.events.length - 1 && event.step === run.step;
    const stage =
      event.pass === false
        ? 3
        : current && run.status === "running"
          ? runningStage(event.step)
          : current && run.outcome !== "pass" && event.pass !== true
            ? 3
            : 4;
    return {
      id: event.at + "-" + i,
      step: event.step,
      title: event.summary || event.step,
      ...actor(event.step),
      note: new Date(event.at).toLocaleString(),
      stage,
    };
  });
  if (
    run.step &&
    run.events.at(-1)?.step !== run.step &&
    ["running", "approval"].includes(run.status)
  )
    tasks.push({
      id: run.id,
      step: run.step,
      title: run.pending?.step || run.step,
      ...actor(run.step),
      note: run.assignedBot || "",
      stage: run.status === "approval" ? 3 : runningStage(run.step),
    });
  return tasks;
}
