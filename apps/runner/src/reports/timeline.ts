import type { Event, RunState } from "@workhub/contracts";

export function payload(event?: Event) {
  return (event?.payload ?? {}) as Record<string, unknown>;
}

interface Cycle {
  cycle: number;
  resolvedAction: string;
  resolvedStepId?: string;
  assignment?: { id: string; agentId?: string; title?: string };
  approvalId?: string;
  executedAttemptId?: string;
  startedAt: string;
  endedAt?: string | null;
  reason?: string;
  directive?: string;
  overrideReason?: string;
  overriddenByPolicy?: boolean;
  actionFailed?: boolean;
  stack?: unknown;
  references?: unknown;
}
export interface Timeline extends RunState {
  reactCycles?: Cycle[];
  observationFrames?: Array<{
    cycle: number;
    snapshotId?: unknown;
    aggregateOutcome?: unknown;
  }>;
}
export function publicState(state: RunState): Timeline {
  const workflow = state.input.workflow;
  if (workflow.executionMode !== "react") return state;
  const labels = new Map<string, string>(),
    counts = new Map<string, number>(),
    attempts = [],
    reactCycles = [],
    observationFrames = [];
  let observation;
  for (const event of state.events ?? []) {
    if (event.type === "react.observed") observation = event;
    if (
      ["react.repeated", "react.human_required", "react.exhausted"].includes(
        event.type,
      )
    ) {
      const cycle: number = reactCycles.length + 1;
      reactCycles.push({
        cycle,
        resolvedAction: "otherwise",
        reason: event.message,
        startedAt: event.at,
        endedAt: event.at,
      });
      observationFrames.push({
        cycle,
        snapshotId: payload(observation).snapshot,
        aggregateOutcome: observation?.message,
      });
    }
    if (event.type !== "react.decision") continue;
    const { target, bot, action, assignment, reason } = event.payload as Record<
      string,
      string
    >;
    const cycle: number = reactCycles.length + 1;
    const label =
      action === "check:verifier" || action === "check:supplement"
        ? "verify"
        : workflow.agents?.find((a) => a.id === bot)?.role;
    const gate = state.approvals?.findLast((a) => a.stepId === target);
    const raw = state.attempts.find((a) => a.stepId === target);
    const executed =
      raw &&
      state.events.some(
        (e) => e.type === "step.started" && e.attemptId === raw.id,
      );
    if (label) {
      labels.set(target, label);

      if (executed) {
        counts.set(label, (counts.get(label) || 0) + 1);
        attempts.push({ ...raw, stepId: label, attemptNo: counts.get(label)! });
      }
    }
    observationFrames.push({
      cycle,
      snapshotId: payload(observation).snapshot,
      aggregateOutcome: observation?.message,
    });
    reactCycles.push({
      cycle,
      reason,
      assignment: label
        ? { id: label, agentId: bot, title: assignment }
        : undefined,
      stack: payload(event).stack,
      references: payload(event).references,
      resolvedAction: action,
      resolvedStepId: label,
      directive: assignment,
      startedAt: event.at,
      endedAt: target ? raw?.endedAt : event.at,
      approvalId: gate?.id,
      executedAttemptId: executed ? raw.id : undefined,
    });
  }
  return {
    ...state,
    attempts,
    reactCycles,
    observationFrames,
    approvals: state.approvals.map((a) => ({
      ...a,
      stepId: labels.get(a.stepId) || a.stepId,
    })),
  };
}
