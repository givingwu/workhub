import { incompleteRecord } from "./fixtures/record.ts";
import type { Timeline } from "../apps/runner/src/reports/history.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { history } from "../apps/runner/src/reports/history.ts";
import {
  frozenPlan,
  historicalPlan,
} from "../packages/agent/src/bots/capabilities.ts";

test("missing history is unknown, not inferred from current runtime or configured integrations", () => {
  const workflow = {
    agents: [
      { id: "decider" },
      { id: "reader", version: 7, purpose: "Frozen", tools: ["write_file"] },
    ],
    steps: [{ id: "research", type: "ai.analysis", agentId: "reader" }],
  };
  const plan = historicalPlan(null, workflow);
  assert.equal(plan.candidates.length, 1);
  const [candidate] = plan.candidates;
  assert.equal(candidate.role, "research");
  assert.equal(candidate.instructions, "Frozen");
  assert.equal(plan.steps[0].botVersion, 7);
  for (const field of [
    "available",
    "tools",
    "conditionalTools",
    "approval",
    "writeScope",
  ] as const)
    assert.equal(candidate[field], null);
  assert.equal(plan.budget.failures, null);
  assert.deepEqual(historicalPlan(null, {}).candidates, []);
  const partial = historicalPlan(
    { candidates: [{ id: "reader", tools: [], available: false }] },
    workflow,
  );
  assert.deepEqual(partial.candidates[0].tools, []);
  assert.equal(partial.candidates[0].available, false);
  assert.equal(partial.candidates[0].conditionalTools, null);
  assert.equal(partial.candidates[0].instructions, "Frozen");
});
test("preview respects gateway allowlist while history never recreates the live roster", () => {
  const workflow: Parameters<typeof frozenPlan>[0] = {
    id: "demo",
    revision: 1,
    executionMode: "react",
    agents: [
      {
        id: "main-agent",
        role: "research",
        purpose: "plan",
        name: "Main",
        writes: "none",
        timeout: 5,
      },
      {
        id: "r",
        name: "Reader",
        timeout: 5,
        role: "research",
        purpose: "write",
        writes: "none",
        reactTools: ["read_file", "write_file"],
      },
    ],
  };
  const p = frozenPlan(workflow, "test");
  assert.deepEqual(
    p.candidates.map((c) => c.id),
    ["r"],
  );
  assert.deepEqual(p.candidates[0].tools, ["read_file"]);
  assert.equal(historicalPlan(null, workflow).candidates[0].tools, null);
});
test("large, missing and unreadable attempt diffs are explicit, and sensitive values remain hidden", () => {
  const state = incompleteRecord<Timeline>({
    id: "r",
    input: { workflow: {} },
    attempts: [{ id: "a", stepId: "fix" }],
    artifacts: [],
  });
  const project = (read?: () => string | null) =>
    history(state, [], read).attempts[0];
  assert.equal(project().patchError, "missing");
  state.artifacts.push(
    incompleteRecord<Timeline["artifacts"][number]>({
      attemptId: "a",
      kind: "diff",
      id: "d",
      size: 100001,
    }),
  );
  let reads = 0;
  assert.equal(
    project(() => {
      reads++;
      return null;
    }).patchError,
    "oversize",
  );
  assert.equal(reads, 0);
  state.artifacts[0].size = 100000;
  const bad = project(() => {
    throw Error("private runtime path");
  });
  assert.equal(bad.patchError, "unreadable");
  assert.ok(!JSON.stringify(bad).includes("private runtime path"));
  const good = project(() => "+ token=private\n+ visible");
  assert.match(good.patch, /visible/);
  assert.doesNotMatch(good.patch, /private/);
});
