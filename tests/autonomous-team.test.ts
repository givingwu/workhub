import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type {
  RunState,
  StepDef,
} from "../packages/contracts/src/agent/contracts.mts";
import {
  attachMember,
  resolveAgent,
} from "../apps/runner/src/execution/agent-policy.ts";
import {
  observationChecks,
  proposeObservation,
} from "../apps/runner/src/verification/supplement.mts";
import { dispatchRequest } from "../packages/agent/src/flowagent/orchestrator.mts";
import { assess } from "../packages/agent/src/verification/verification.mts";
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

test("review can append an isolated observation, never replace original checks or approve missing evidence", async (t) => {
  const runner = resolve("apps/runner/src/verification/regression.mts");
  const f = await fixture(t, false, false, false, {
    spec: "Add two integers",
    source: "export const add=(a,b)=>a-b",
    command: [process.execPath, runner, "{}"],
  });
  const state = {
    id: "run",
    repoRoot: resolve(f.root, "repo"),
    baseCommit: "HEAD",
    cursor: 3,
    checkSnapshot: "tree",
    verifiedSnapshot: "tree",
    input: {
      task: "add",
      criteria: [
        { id: "AC-1", required: true, command: [], methods: ["review"] },
      ],
      workflow: {
        executionMode: "react",
        writeFiles: ["src/solve.js"],
        agents: [{ id: "review", role: "review", skills: [], writes: "none" }],
      },
      checks: [
        {
          id: "original",
          command: [process.execPath, runner, "{}"],
          criterionIds: ["AC-1"],
        },
      ],
    },
    attempts: [
      {
        id: "check",
        status: "succeeded",
        definition: { type: "command.check" },
      },
      { id: "review", definition: { type: "ai.verification" } },
    ],
    review: {
      outcome: "review",
      criteria: [
        { id: "AC-1", status: "review", reason: "Missing signed inputs" },
      ],
    },
    outputs: {},
    limitations: [],
    evidence: [
      {
        id: "ev",
        attemptId: "check",
        checkId: "run-original",
        criterionId: "AC-1",
        snapshotId: "tree",
        exitCode: 0,
        passed: true,
        output: "ok",
      },
    ],
  } as unknown as RunState;
  const before = structuredClone(state.input);
  const next = () =>
    dispatchRequest(state, "review", assess(state)).schema.properties.action
      .enum;
  assert.deepEqual(next(), ["stop", "check:supplement"]);
  const signal = new AbortController().signal;
  const data = {
    criterionId: "AC-1",
    test: "import {add} from './src/solve.js';export default add(-1,3)",
    expected: "2",
  };
  const generate = (extra: object) =>
    proposeObservation(state, "signed", signal, async () => ({
      ...data,
      ...extra,
    }));
  await assert.rejects(generate({ command: ["sh"] }), /valid baseline/);
  await assert.rejects(generate({ criterionId: "AC-99" }), /valid baseline/);
  const extra = await generate({});
  assert.equal(JSON.parse(extra.baseline).actual, -4);
  state.supplements = [extra];
  assert.equal(observationChecks(state)[0].command[1], runner);
  assert.deepEqual(state.input, before);
  state.review!.criteria[0].reason = "DECISION: choose a policy";
  assert.deepEqual(next(), ["stop"]);
  state.review!.criteria[0].status = "pass";
  state.review!.outcome = "pass";
  assert.notEqual(assess(state)[0].outcome, "pass");
  state.evidence.push({
    ...state.evidence[0],
    id: "new",
    checkId: "run-supplement-1",
  });
  assert.equal(assess(state)[0].outcome, "pass");
  state.evidence.shift();
  assert.notEqual(assess(state)[0].outcome, "pass");
});
