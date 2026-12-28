import { HumanAcceptance } from "@workhub/contracts/acceptance.mts";
import { z } from "zod";

import { type RunState } from "@workhub/contracts/contracts.mts";
import type { Storage } from "@workhub/database/store.mts";
import type { Repository } from "@workhub/providers/git/repository.mts";

import type { RunJournal } from "./journal.ts";
export function createReview(
  storage: Pick<Storage, "get" | "replay" | "idempotent" | "commit">,
  repository: () => Pick<Repository, "snapshot">,
  journal: Pick<RunJournal, "event" | "validateEvidenceArtifacts">,
  launch: (state: RunState) => void,
) {
  async function accept(id: string, value: z.infer<typeof HumanAcceptance>) {
    const input = HumanAcceptance.parse(value);
    const state = storage.get(id);
    if (state?.status !== "completed" || !state.worktree)
      throw Error("Accept only completed runs with an accessible checkout");
    const actual = await repository().snapshot(id, state.worktree);
    return storage.idempotent(
      "acceptance:" + input.idempotencyKey,
      { id, ...input },
      () => {
        if (
          storage.get(id)?.revision !== input.expectedRevision ||
          state.inputHash !== input.inputHash ||
          actual !== input.expectedSnapshot
        )
          throw Object.assign(
            Error(
              "Acceptance context changed; reload and inspect the current checkout",
            ),
            { status: 409 },
          );
        const criterion = state.input.criteria.find(
          (c) => c.id === input.criterionId,
        );
        if (!criterion || criterion.scope === "project")
          throw Error("Choose a task acceptance condition");
        if (state.checkSnapshot && state.checkSnapshot !== actual)
          throw Error("Command evidence is stale; use a newly confirmed Run");
        journal.validateEvidenceArtifacts(state);
        if (!state.checkSnapshot) state.checkSnapshot = actual;
        state.manualAssessments ||= [];
        state.manualAssessments.push({
          criterionId: input.criterionId,
          outcome: input.outcome,
          reason: input.reason,
          actor: input.actor,
          snapshotId: actual,
          inputHash: state.inputHash,
          at: new Date().toISOString(),
        });
        storage.commit(state, {
          step: "verification",
          type: "acceptance.recorded",
          message: "Operator observation recorded; no commands executed",
          payload: state.manualAssessments.at(-1),
        });
        return { id, revision: state.revision };
      },
    );
  }
  async function decision(
    id: string,
    value: {
      approvalId: string;
      decision: "approve" | "reject";
      expectedRevision: number;
      operationDigest: string;
      actor: string;
      comment?: string;
      idempotencyKey: string;
    },
  ) {
    const state = storage.get(id);
    if (!state) throw Error("Run not found");
    const approval = state.approvals.find((a) => a.id === value.approvalId);
    if (!approval) throw Error("Approval not found");
    const prior = storage.replay<{ id: string; status: string }>(
      "decision:" + value.idempotencyKey,
      value,
    );
    if (prior) return prior;
    if (
      state.status !== "awaiting_approval" ||
      state.revision !== value.expectedRevision ||
      approval.status !== "pending" ||
      approval.operationDigest !== value.operationDigest
    )
      throw Object.assign(Error("Approval is no longer current"), {
        status: 409,
      });
    const current = await repository().snapshot(id, state.worktree!);
    if (current !== approval.snapshotId) {
      approval.status = "invalidated";
      state.status = "completed";
      state.outcome = "review";
      state.endedAt = new Date().toISOString();
      const attempt = state.attempts.find((a) => a.id === approval.attemptId);
      if (attempt) {
        attempt.status = "interrupted";
        attempt.endedAt = state.endedAt;
        attempt.terminationReason = "context_changed";
      }
      journal.event(
        state,
        approval.stepId,
        "approval.invalidated",
        "Checkout changed while waiting. Start a newly confirmed Run.",
      );
      throw Object.assign(Error("Approval snapshot changed"), { status: 409 });
    }
    const result = storage.idempotent(
      "decision:" + value.idempotencyKey,
      value,
      () => {
        const current = storage.get(id);
        if (
          current?.revision !== value.expectedRevision ||
          current.approvals.find((a) => a.id === value.approvalId)?.status !==
            "pending"
        )
          throw Object.assign(Error("Approval revision conflict"), {
            status: 409,
          });
        approval.status =
          value.decision === "approve" ? "approved" : "rejected";
        approval.actor = value.actor;
        approval.comment = value.comment;
        approval.decisionAt = new Date().toISOString();
        if (value.decision === "reject") {
          state.status = "cancelled";
          state.endedAt = approval.decisionAt;
          const attempt = state.attempts.find(
            (a) => a.id === approval.attemptId,
          );
          if (attempt) {
            attempt.status = "cancelled";
            attempt.endedAt = approval.decisionAt;
            attempt.terminationReason = "approval_rejected";
          }
        } else state.status = "queued";
        journal.event(
          state,
          approval.stepId,
          "approval." + approval.status,
          value.comment || `Human ${value.decision}`,
        );
        return { id, status: state.status };
      },
    );
    if (value.decision === "approve") launch(state);
    return result;
  }
  return { accept, decision };
}
