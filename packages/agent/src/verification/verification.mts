import { randomUUID } from "node:crypto";
import { plannedChecks } from "@workhub/contracts/acceptance";
import type { Assessment, Outcome, RunState } from "@workhub/contracts";
export function assess(
  state: RunState,
  freshness: "current" | "changed" | "unknown" | "not_applicable" = "current",
): Assessment[] {
  return state.input.criteria.map((c) => {
    const history = state.evidence.filter(
        (e) =>
          e.criterionId === c.id &&
          (state.input.workflow.executionMode !== "react" ||
            (state.checkSnapshot && e.snapshotId === state.checkSnapshot)),
      ),
      ev = [...new Map(history.map((e) => [e.checkId, e])).values()],
      review = state.review?.criteria.find((r) => r.id === c.id),
      checks = plannedChecks(state.input).filter((check) =>
        check.criterionIds.includes(c.id),
      ),
      manual = state.manualAssessments
        ?.filter(
          (item) =>
            item.criterionId === c.id &&
            item.inputHash === state.inputHash &&
            item.snapshotId === state.checkSnapshot,
        )
        .at(-1),
      needsManual =
        c.methods?.some(
          (method) => method === "manual" || method === "screenshot",
        ) ||
        (!checks.length && !c.methods?.includes("review")),
      blocking = state.review?.findings?.some(
        (finding) =>
          finding.severity === "blocking" &&
          !finding.resolved &&
          (!finding.criterionId || finding.criterionId === c.id),
      );
    const checksPassed =
      (state.supplements ?? []).every(
        (item, i) =>
          item.criterionId !== c.id ||
          ev.some((e) => e.checkId === state.id + "-supplement-" + (i + 1)),
      ) &&
      checks.every((check) =>
        ev.some((e) => e.checkId === state.id + "-" + check.id),
      ) &&
      ev.every((e) => e.passed && e.snapshotId === state.checkSnapshot);
    let missingObservation: Assessment["missingObservation"];
    let outcome: Outcome = "review",
      reason = "Missing command evidence or independent review";
    if (freshness === "changed" || freshness === "unknown")
      reason = "Evidence snapshot is " + freshness;
    else if (manual?.outcome === "fail") {
      outcome = "fail";
      reason = manual.reason;
    } else if (
      ev.some(
        (e) =>
          (e.exitCode !== null && e.exitCode !== 0 && !e.terminationReason) ||
          e.reports?.some((r) => (r.failures || 0) > 0),
      )
    ) {
      outcome = "fail";
      reason = "Required command executed and failed";
    } else if (review?.status === "fail") {
      outcome = "fail";
      reason = review.reason;
    } else if (blocking) {
      reason = "Unresolved blocking review finding";
    } else if (
      state.input.workflow.executionMode === "react" &&
      needsManual &&
      c.methods?.includes("review") &&
      (review?.status !== "pass" ||
        !state.checkSnapshot ||
        state.verifiedSnapshot !== state.checkSnapshot)
    ) {
      reason =
        review?.reason || "Independent review required before human acceptance";
    } else if (needsManual && !manual) {
      reason =
        "Human observation required for the requested verification methods";
      if (
        state.input.workflow.executionMode === "react" &&
        c.scope !== "project" &&
        checksPassed &&
        state.checkSnapshot
      ) {
        if (c.methods?.includes("screenshot"))
          missingObservation = "screenshot";
        else if (c.methods?.includes("manual")) missingObservation = "manual";
      }
    } else if (
      checksPassed &&
      (checks.length > 0 ||
        manual ||
        (c.methods?.includes("review") && state.reviewArtifactIds?.length)) &&
      (manual ||
        (review?.status === "pass" &&
          state.verifiedSnapshot === state.checkSnapshot)) &&
      state.checkSnapshot
    ) {
      outcome = "pass";
      reason = manual?.reason || review?.reason || "Verified";
    } else if (review) reason = review.reason;
    return {
      id: "assessment-" + randomUUID(),
      criterionId: c.id,
      outcome,
      evidenceIds: ev.map((e) => e.id),
      ...(missingObservation && { missingObservation }),
      reason,
      limitations: [...state.limitations],
      assessedAt: new Date().toISOString(),
    };
  });
}
export function outcome(state: RunState, assessments: Assessment[]): Outcome {
  if (state.detourExhausted) return "review";
  const required = new Set(
    state.input.criteria.filter((c) => c.required).map((c) => c.id),
  );
  const rows = assessments.filter(
    (a) => a.criterionId && required.has(a.criterionId),
  );
  return rows.some((a) => a.outcome === "fail")
    ? "fail"
    : rows.length === required.size &&
        rows.length > 0 &&
        rows.every((a) => a.outcome === "pass")
      ? "pass"
      : "review";
}
