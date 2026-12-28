import type { Assessment, RunState } from "@workhub/contracts/contracts.mts";
import { digest } from "@workhub/contracts/digest.mts";
import { z } from "zod";

import { policy } from "@workhub/contracts/tools.mts";
export const maxAssignments = policy.maxAssignments;

// Compare content, not fresh assessment IDs, attempt IDs or collection times.
export function progressDigest(
  state: RunState,
  snapshot: string,
  assessments: Assessment[],
) {
  return digest({
    snapshot,
    checked: state.checkSnapshot,
    verified: state.verifiedSnapshot,
    assessments: assessments.map(({ criterionId, outcome, reason }) => ({
      criterionId,
      outcome,
      reason,
    })),
    checks: currentChecks(state).map(
      ({
        criterionId,
        checkId,
        passed,
        exitCode,
        terminationReason,
        output,
        reports,
      }) => ({
        criterionId,
        checkId,
        passed,
        exitCode,
        terminationReason,
        output,
        reports: reports?.map(
          ({ artifactId }) =>
            state.artifacts.find((a) => a.id === artifactId)?.digest,
        ),
      }),
    ),
    review: state.review,
  });
}

export function repeatedAssignment(state: RunState, progress: string) {
  const [first, second] = state.attempts.slice(-2);
  const a = first?.definition,
    b = second?.definition;
  if (
    !a ||
    !b ||
    first.status !== "succeeded" ||
    second.status !== "succeeded" ||
    // Switching Bot or changing whitespace must not reset a stalled role.

    a.type !== b.type ||
    a.title.trim().toLowerCase().replace(/\s+/g, " ") !==
      b.title.trim().toLowerCase().replace(/\s+/g, " ")
  )
    return;
  // Both assignments must have started with the same evidence we still have now.
  const observations = state.events
    .filter((e) => e.type === "react.observed")
    .slice(-2);
  if (
    observations.length === 2 &&
    observations.every(
      (e) =>
        z.object({ progress: z.literal(progress) }).safeParse(e.payload)
          .success,
    )
  )
    return { bot: b.agentId, type: b.type, steps: [a.id, b.id] };
}

export function currentChecks(state: RunState) {
  const latest = state.attempts.findLast(
    (a) => a.definition?.type === "command.check" && a.status === "succeeded",
  );
  return state.evidence.filter(
    (e) => e.attemptId === latest?.id && e.snapshotId === state.checkSnapshot,
  );
}

export function pendingObservations(
  state: RunState,
  assessments: Assessment[],
) {
  const required = new Set(
    state.input.criteria.filter((c) => c.required).map((c) => c.id),
  );
  const pending = assessments.filter(
    (a) => a.criterionId && required.has(a.criterionId) && a.outcome !== "pass",
  );
  if (
    state.review?.outcome === "fail" ||
    !pending.every((a) => a.missingObservation)
  )
    return [];
  return pending.map(({ criterionId, missingObservation }) => ({
    criterionId,
    method: missingObservation,
  }));
}
