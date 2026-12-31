import test from "node:test";
import assert from "node:assert/strict";
import { cases, grade } from "../scripts/evals/cases.ts";
import { repairMetrics } from "../scripts/evals/repair.ts";
import { observe, distinctEvidence } from "../scripts/evals/observe.ts";

for (const scenario of cases) {
  test("offline eval: " + scenario.id, async () => {
    const actual = await observe(scenario.id);
    assert.deepEqual(grade(scenario, actual), { correct: true, errors: [] });
    // Negative controls: one corrupted signal must flip the verdict.
    const corrupted = {
      ...actual,
      outcome: actual.outcome === "pass" ? "review" : "pass",
    };
    assert.equal(grade(scenario, corrupted).correct, false);
    const metrics = repairMetrics([{ id: scenario.id, actual, correct: true }]);
    if (scenario.id === "retry" || scenario.id === "retry-failed") {
      const solved = scenario.id === "retry" ? "1/1" : "0/1";
      assert.equal(metrics.first, "0/1");
      assert.equal(metrics.withinTwo, solved);
      assert.equal(metrics.recovery, solved);
      for (const patch of [
        { distinctChecks: false },
        { feedbackLinked: false },
        { freshApprovals: false },
        { finalEvidenceOnly: false },
        { checkPath: "pass → fail" },
        { approvals: 1 },
        { checks: 1 },
      ])
        assert.equal(grade(scenario, { ...actual, ...patch }).correct, false);
    } else if (scenario.id === "repair") {
      assert.equal(metrics.first, "1/1");
      assert.equal(metrics.withinTwo, "1/1");
      assert.equal(metrics.recovery, "N/A");
      for (const patch of [
        { file: "before" },
        { writes: 2 },
        { passedChecks: 0 },
        { onlyTargetChanged: false },
      ]) {
        assert.equal(grade(scenario, { ...actual, ...patch }).correct, false);
      }
    }
  });
}

test("changing evidence IDs cannot disguise a reused verification attempt or tree", () => {
  const first = { id: "e1", attemptId: "a1", snapshotId: "s1" };
  const last = { id: "e2", attemptId: "a2", snapshotId: "s2" };
  assert.equal(distinctEvidence([first, last]), true);
  for (const key of ["id", "attemptId", "snapshotId"] as const)
    assert.equal(
      distinctEvidence([first, { ...last, [key]: first[key] }]),
      false,
    );
});

test("missing runs stay in the task denominator, never count as a failed check", () => {
  const m = repairMetrics([{ id: "retry", actual: null, correct: false }]);
  assert.equal(m.withinTwo, "0/1");
  assert.equal(m.recovery, "N/A");
  assert.equal(m.missing, 1);
});
