import type { StoredRun } from "../run.types.ts";
import { safe, type Timeline } from "./history.ts";

// List, start and detail must expose the same status and approval snapshot.
export function projectRun(r: StoredRun, s: Timeline) {
  const gate = s.approvals.find((a) => a.status === "pending");
  const status = s.approvals.some((a) => a.status === "rejected")
    ? "rejected"
    : {
        queued: "running",
        running: "running",
        cancelling: "running",
        completed: "review",
        awaiting_approval: "approval",
        failed: "failed",
        interrupted: "interrupted",
        cancelled: "interrupted",
        rejected: "rejected",
      }[s.status] || "running";
  const events = (s.reactCycles || []).flatMap((c) => {
    const tree = s.observationFrames?.find(
      (f) => f.cycle === c.cycle,
    )?.snapshotId;
    const attempt = s.attempts.find((a) => a.id === c.executedAttemptId);
    const result: Array<{
      step?: string;
      summary: string;
      at: string;
      tree: unknown;
      pass?: boolean;
      ms?: number;
    }> = [
      {
        step: "decide",
        summary: safe(c.overrideReason || c.reason),
        at: c.startedAt,
        tree,
      },
    ];
    if (attempt)
      result.push({
        step: c.resolvedStepId,
        summary: safe(c.directive || attempt.stepId),
        at: attempt.endedAt || attempt.startedAt,
        pass: attempt.status === "succeeded" && !c.actionFailed,
        ms: attempt.endedAt
          ? Date.parse(attempt.endedAt) - Date.parse(attempt.startedAt)
          : undefined,
        tree,
      });
    return result;
  });
  const assignments = (s.reactCycles ?? []).filter(
    (c) =>
      c.assignment &&
      (c.executedAttemptId || (gate && c.approvalId === gate.id)),
  );
  const nameOf = (id?: string) =>
    id ? s.input.workflow.agents.find((a) => a.id === id)?.name : undefined;
  const botPath = assignments.flatMap((c) => {
    const name = nameOf(c.assignment?.agentId);
    return name ? [safe(name, 48)] : [];
  });
  const pending = gate && {
    digest: gate.operationDigest,
    tree: gate.snapshotId,
    id: gate.id,
    step: gate.stepId,
    patch:
      gate.stepId === "verify"
        ? JSON.stringify(s.input.checks.map((c) => c.command))
        : safe(s.reactCycles?.at(-1)?.directive || gate.stepId),
  };
  return {
    ...r,
    status,
    assignedBot: nameOf(assignments.at(-1)?.assignment?.agentId),
    botPath,
    events,
    pending,
    revision: s.revision,
    tree: s.checkSnapshot,
    ended: s.endedAt,
    step: gate?.stepId || s.attempts.at(-1)?.stepId || s.status,
    error: s.approvals.some((a) => a.status === "invalidated")
      ? "STALE"
      : s.status === "interrupted"
        ? "RESTART"
        : s.status === "cancelled"
          ? "STOP"
          : s.error
            ? "RUNNER"
            : undefined,
    approvals: s.approvals.map(
      ({ id, stepId, status, decisionAt, comment }) => ({
        comment: safe(comment),
        id,
        stepId,
        status,
        decisionAt,
      }),
    ),
  };
}
