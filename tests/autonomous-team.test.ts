import test from "node:test";
import assert from "node:assert/strict";
import type {
  RunState,
  StepDef,
} from "../packages/contracts/src/agent/contracts.mts";
import {
  attachMember,
  resolveAgent,
} from "../apps/runner/src/execution/agent-policy.ts";
import { fixture } from "./fixtures/engine.ts";

test("a run reuses scoped members across repairs, releases the team and preserves history", async (t) => {
  const f = await fixture(t, true);
  await f.start(await f.preview());
  for (let i = 0; i < 2; i++) {
    const r = await f.wait();
    assert.ok(r.pending);
    await f.service.action(r, "approve", r.pending.digest, r);
  }
  const run = await f.wait();
  const state = f.service.storage.get(run.flowId)!;
  assert.equal(state.outcome, "pass");
  assert.equal(state.team?.length, 2);
  assert.equal(state.events.filter((e) => e.type === "bot.reused").length, 1);
  assert.equal(
    state.events.filter((e) => e.type === "team.released").length,
    1,
  );
  const [fix, review] = state.team!;
  assert.ok(fix.tools.includes("write_file"));
  assert.ok(!review.tools.includes("write_file"));
  const step = state.attempts[0].definition!;
  assert.throws(() => resolveAgent(state, step), /released/);
  await f.restart();
  const { trace } = await f.service.flowDetail(run);
  assert.equal(
    trace.team?.every((m) => m.released),
    true,
  );
  assert.deepEqual(
    trace.assignments.filter((a) => a.stepId === "fix").map((a) => a.memberId),
    [fix.id, fix.id],
  );
});

test("cancellation retires a pending member and a second run cannot use its identity", async (t) => {
  const f = await fixture(t);
  await f.start(await f.preview());
  const run = await f.wait();
  await f.service.flow.cancel(run.flowId, "cancel-team");
  const state = f.service.storage.get(run.flowId)!;
  assert.equal(
    state.events.find((e) => e.type === "team.released")?.message,
    "cancelled",
  );
  const other = {
    ...state,
    id: "other",
    endedAt: null,
    team: [],
    status: "running",
  } as RunState;
  const step = structuredClone(state.attempts[0].definition!) as StepDef;
  assert.throws(() => resolveAgent(other, step), /Invalid run member/);
  delete step.config.memberId;
  assert.notEqual(attachMember(other, step).id, state.team?.[0].id);
});
