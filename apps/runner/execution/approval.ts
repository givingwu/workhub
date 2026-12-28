import { randomUUID } from "node:crypto";

import {
  type Attempt,
  type RunState,
  type StepDef,
} from "@workhub/contracts/contracts.mts";
import { digest } from "@workhub/contracts/digest.mts";

import type { ApprovalPorts } from "./ports.ts";
export async function ensureApproval(
  ports: ApprovalPorts,
  state: RunState,
  step: StepDef,
  attempt: Attempt,
  reason: string,
  spec: unknown,
  scopedWrite = false,
) {
  const snapshotId = await ports.repository.snapshot(state.id, state.worktree!),
    operationDigest = digest({
      step,
      spec,
      snapshotId,
      attemptId: attempt.id,
      detour: state.detours?.length || 0,
    }),
    existing = state.approvals.find(
      (a) =>
        a.stepId === step.id &&
        a.operationDigest === operationDigest &&
        a.status === "approved",
    );
  if (existing) return true;
  const approval = {
    id: "approval-" + randomUUID(),
    stepId: step.id,
    attemptId: attempt.id,
    operationDigest,
    snapshotId,
    status: "pending" as const,
  };
  if (
    scopedWrite &&
    state.input.workflow.writeFiles?.length &&
    state.input.workflow.executionMode === "react" &&
    step.type === "ai.implementation" &&
    state.input.checks.length &&
    state.checkSnapshot === snapshotId
  ) {
    const decisionAt = new Date().toISOString();
    state.approvals.push({
      ...approval,
      status: "approved",
      actor: "FlowAgent",
      decisionAt,
      comment: "FlowAgent · run scope",
    });
    ports.journal.event(
      state,
      step.id,
      "approval.approved",
      "FlowAgent · run scope",
      {
        approvalId: approval.id,
        operationDigest,
        snapshotId,
        files: state.input.workflow.writeFiles,
      },
      attempt.id,
    );
    return true;
  }
  state.approvals.push(approval);
  attempt.status = "waiting";
  state.status = "awaiting_approval";
  ports.journal.event(
    state,
    step.id,
    "approval.requested",
    reason,
    { approvalId: approval.id, operationDigest, snapshotId, spec },
    attempt.id,
  );
  return false;
}
