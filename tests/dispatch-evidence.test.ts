import test from "node:test";
import assert from "node:assert/strict";
import { resolveAgent } from "../apps/runner/src/execution/agent-policy.ts";
import {
  compareChecks,
  observedValue,
  type Criterion,
} from "../apps/web/src/modules/issues/components/EvidenceComparison/comparison.ts";
type RunState = Parameters<typeof resolveAgent>[0];
type StepDef = Parameters<typeof resolveAgent>[1];
test("each assignment narrows optional skills without changing the frozen Bot", () => {
  const skill = {
    id: "ui",
    onDemand: true,
    execution: { kind: "instructions", text: "layout" },
  };
  const skills = [
    skill,
    { ...skill, id: "data" },
    { ...skill, id: "policy", onDemand: false },
    { ...skill, id: "off", enabled: false },
  ];
  const state = {
    input: { workflow: { agents: [{ id: "fix", skills, timeout: 1 }] } },
  } as unknown as RunState;
  const resolve = (skillIds?: string[]) =>
    resolveAgent(state, {
      agentId: "fix",
      config: { skillIds },
    } as unknown as StepDef).skills.map((s) => s.id);
  assert.deepEqual(resolve(["ui"]), ["ui", "policy"]);
  assert.deepEqual(resolve(["data"]), ["data", "policy"]);
  assert.deepEqual(resolve([]), ["policy"]);
  assert.deepEqual(resolve(), ["ui", "data", "policy"]);
  for (const ids of [["off"], ["policy"], ["ui", "ui"], ["bad"]])
    assert.throws(() => resolve(ids), /Invalid frozen/);
});
test("comparison keeps checks separate and never uses a historical pass for a missing retest", () => {
  const baseline = { check: "layout", before: true, current: true };
  const old = { check: "layout", before: false, current: false, passed: true };
  const retest = { check: "data", current: true, output: '{"actual":0}' };
  const row = {
    checks: ["layout", "data"],
    observations: [baseline, old, retest],
  } as unknown as Criterion;
  const [layout, data] = compareChecks(row);
  assert.equal(layout.before, baseline);
  assert.equal(layout.current, undefined);
  assert.equal(data.before, undefined);
  assert.equal(data.current, retest);
  assert.equal(observedValue(data.current!), "0");
});
