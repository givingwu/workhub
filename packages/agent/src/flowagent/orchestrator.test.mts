import { expect, it } from "vitest";
import { draft, defaults } from "../workflow/workflow.mts";
import { StartInput, type RunState } from "@workhub/contracts";
import {
  observe,
  dispatchRequest,
  maxAssignments,
  repeatedAssignment,
} from "./orchestrator.mts";

function fixture() {
  const input = StartInput.parse({
    ...draft(
      {
        issue: { url: "https://example.org/issues/1", repo: "org/repo" },
        account: { login: "fixture", host: "example.org", provider: "GitLab" },
        bots: defaults,
        criteria: ["visible"],
        branch: "main",
      },
      null,
    ),
    confirmed: true,
    preflightToken: "test",
    idempotencyKey: "example1",
  });
  return {
    input,
    cursor: 0,
    attempts: [],
    events: [],
    artifacts: [],
    evidence: [],
    limitations: [],
    outputs: {},
    checkSnapshot: null,
    verifiedSnapshot: null,
  } as unknown as RunState;
}
const choice = (action: string, assignment = "Inspect") =>
  JSON.stringify({ action, assignment, reason: "fixture" });
it("restricts decisions to frozen capabilities and verified outcomes", () => {
  const s = fixture(),
    request = observe(s, "head", () => {})!;
  expect(request.agent.writes).toBe("none");
  for (const action of [
    "finish",
    "dispatch:bot-003",
    "dispatch:main-agent",
    "dispatch:unknown",
    "command.run",
  ])
    expect(() => request.parse(choice(action))).toThrow();
  expect(() => request.parse(choice("dispatch:bot-002", ""))).toThrow();
  expect(
    request.parse(choice("dispatch:bot-001")).target?.capabilityProfile,
  ).toBe("read-only");
  expect(
    request.parse(choice("dispatch:bot-002")).target?.capabilityProfile,
  ).toBe("workspace-write");
  expect(
    request.parse(choice("check:verifier")).target?.agentId,
  ).toBeUndefined();
});
it("returns to the operator when only a manual observation is missing", () => {
  const s = fixture();
  s.checkSnapshot = "head";
  const events: string[] = [];
  expect(
    observe(s, "head", (_, __, type) => events.push(type)),
  ).toBeUndefined();
  expect(events.at(-1)).toBe("react.human_required");
});
it("stops on budget exhaustion and only permits finish after pass", () => {
  const s = fixture();
  s.cursor = maxAssignments;
  expect(observe(s, "head", () => {})).toBeUndefined();
  s.cursor = 1;
  const request = dispatchRequest(s, "pass", []);
  expect(request.parse(choice("finish")).target).toBeUndefined();
  expect(() => request.parse(choice("dispatch:bot-002"))).toThrow();
});
it("exposes frozen specialists and repository indicators, not unregistered Bot IDs", () => {
  const s = fixture();
  const fix = s.input.workflow.agents[1];
  s.input.workflow.agents.push({
    ...fix,
    id: "backend",
    name: "Service",
    purpose: "HTTP middleware",
    version: 4,
  });
  const request = dispatchRequest(
    s,
    "review",
    [],
    ["package.json", "on-headers"],
  );
  const data = JSON.parse(request.prompt.split("\n").at(-1)!);
  expect(data.stack).toEqual(["package.json", "on-headers"]);
  expect(data.candidates.at(-1)).toMatchObject({
    action: "dispatch:backend",
    version: 4,
    purpose: "HTTP middleware",
  });
  expect(request.parse(choice("dispatch:backend")).target).toMatchObject({
    agentId: "backend",
    capabilityProfile: "workspace-write",
  });
  expect(() => request.parse(choice("dispatch:late"))).toThrow();
});
it("the same stalled role cannot loop by alternating specialists", () => {
  const s = fixture();
  for (const id of ["a", "b"]) {
    s.attempts.push({
      status: "succeeded",
      definition: {
        id,
        agentId: id,
        type: "ai.analysis",
        title: id === "a" ? "Inspect logs" : "Inspect  logs ",
      },
    } as RunState["attempts"][number]);
    s.events.push({
      type: "react.observed",
      payload: { progress: "same" },
    } as RunState["events"][number]);
  }
  expect(repeatedAssignment(s, "same")?.steps).toEqual(["a", "b"]);
  expect(repeatedAssignment(s, "changed")).toBeUndefined();
});
it("requires a baseline before dispatching an implementation for a draft", () => {
  const state = fixture();
  state.input.task = JSON.stringify({ baselineRequired: true });
  state.input.checks = [
    {
      id: "test",
      criterionIds: ["AC-1"],
      kind: "unit",
      command: ["node", "test.js"],
      reports: [],
    },
  ];
  const request = dispatchRequest(state, "review", []);
  expect(() => request.parse(choice("dispatch:bot-002"))).toThrow();
  expect(request.parse(choice("check:verifier")).target?.type).toBe(
    "command.check",
  );
  state.cursor = 1;
  expect(
    dispatchRequest(state, "review", []).parse(choice("dispatch:bot-002"))
      .target?.type,
  ).toBe("ai.implementation");
});

it("reserves a retest and independent review after a scoped fix", () => {
  const s = fixture();
  s.input.workflow.writeFiles = ["app.txt"];
  s.input.workflow.maxAssignments = 13;
  s.cursor = 7;
  s.checkSnapshot = "checked";
  const fix = choice("dispatch:bot-002");
  const target = dispatchRequest(s, "fail", []).parse(fix).target;
  expect(target?.type).toBe("ai.implementation");
  s.attempts.push({ definition: target } as RunState["attempts"][number]);
  s.cursor++;
  const after = dispatchRequest(s, "fail", []);
  expect(() => after.parse(fix)).toThrow();
  expect(after.parse(choice("check:verifier")).target?.type).toBe(
    "command.check",
  );
  s.attempts.pop();
  s.cursor = 12;
  expect(() =>
    dispatchRequest(s, "review", []).parse(choice("check:verifier")),
  ).toThrow();
  expect(
    dispatchRequest(s, "review", []).parse(choice("dispatch:bot-003")).target
      ?.type,
  ).toBe("ai.verification");
  s.cursor = 11;
  expect(() => dispatchRequest(s, "fail", []).parse(fix)).toThrow();
  expect(
    dispatchRequest(s, "review", []).parse(choice("dispatch:bot-003")).target
      ?.type,
  ).toBe("ai.verification");
});

it("freezes coordination guidance independently of the Bot roster without granting tools", () => {
  const state = fixture();
  const coordinator = {
    instructions: "Reproduce before dispatching a fix",
    skills: ["pstack:principle-prove-it-works"],
  };
  const make = () =>
    draft(
      {
        issue: { url: "https://example.org/issues/1", repo: "org/repo" },
        account: { login: "fixture", host: "example.org", provider: "GitLab" },
        bots: defaults,
        criteria: ["visible"],
        branch: "main",
        coordinator,
      },
      null,
    );
  const plan = make();
  state.input.workflow = StartInput.parse({
    ...state.input,
    workflow: plan.workflow,
  }).workflow;
  coordinator.instructions = "changed";
  expect(make().workflow.id).not.toEqual(plan.workflow.id);
  const req = dispatchRequest(state, "review", []);
  expect(req.prompt).toContain("Reproduce before dispatching a fix");
  expect(req.prompt).toContain("Prove It Works");
  expect(req.agent.writes).toBe("none");
  expect(req.agent.tools).toEqual([]);
  expect(plan.workflow.agents.every((a) => !a.skills.length)).toBe(true);
});

it.each([8, 13])(
  "reserves the last two slots in an ordinary %i-assignment run",
  (budget) => {
    const s = fixture();
    expect(s.input.workflow.maxAssignments).toBe(13);
    s.input.workflow.maxAssignments = budget;
    s.cursor = budget - 3;
    const fix = dispatchRequest(s, "fail", []).parse(
      choice("dispatch:bot-002"),
    ).target;
    s.attempts.push({
      definition: fix,
      status: "succeeded",
    } as RunState["attempts"][number]);
    s.cursor++;
    const after = dispatchRequest(s, "fail", []);
    expect(after.schema.properties.action.enum).toEqual([
      "stop",
      "check:verifier",
    ]);
    s.attempts.push({
      definition: after.parse(choice("check:verifier")).target,
      status: "succeeded",
    } as RunState["attempts"][number]);
    s.checkSnapshot = "latest";
    s.cursor++;
    expect(
      dispatchRequest(s, "fail", []).schema.properties.action.enum,
    ).toEqual(["stop", "dispatch:bot-003"]);
    s.cursor++;
    expect(observe(s, "latest", () => {})).toBeUndefined();
  },
);

it("allows another repair after failed checks at round eight and prioritizes review of a passing repair", () => {
  const s = fixture();
  s.cursor = 8;
  s.id = "demo";
  s.input.checks = [
    {
      id: "smoke",
      criterionIds: ["AC-1"],
      kind: "unit",
      command: ["node", "test.js"],
      reports: [],
    },
  ];
  s.checkSnapshot = "current";
  s.attempts = [
    { definition: { type: "ai.implementation" }, status: "succeeded" },
    { id: "test", definition: { type: "command.check" }, status: "succeeded" },
  ] as RunState["attempts"];
  s.evidence = [
    {
      attemptId: "test",
      checkId: "demo-smoke",
      output: "smoke",
      snapshotId: "current",
      passed: false,
    },
  ] as RunState["evidence"];
  expect(
    dispatchRequest(s, "fail", []).schema.properties.action.enum,
  ).toContain("dispatch:bot-002");
  s.evidence[0].passed = true;
  expect(
    dispatchRequest(s, "review", []).schema.properties.action.enum,
  ).toEqual(["stop", "dispatch:bot-003"]);
  s.evidence[0].snapshotId = "old";
  expect(
    dispatchRequest(s, "review", []).schema.properties.action.enum,
  ).toContain("check:verifier");
});

it("limits skill selection to the assigned Bot's optional instructions", () => {
  const s = fixture();
  const skill = {
    id: "ui",
    name: "UI",
    description: "Layout",
    onDemand: true,
    execution: { kind: "instructions" as const, text: "Check layout" },
  };
  const fix = s.input.workflow.agents.find((a) => a.id === "bot-002")!;
  fix.skills = [
    skill,
    { ...skill, id: "required", onDemand: false },
    { ...skill, id: "disabled", enabled: false },
    ...["data", "test", "other"].map((id) => ({ ...skill, id })),
  ];
  const req = observe(s, "head", () => {})!;
  const select = (skillIds: string[], action = "dispatch:bot-002") =>
    req.parse(
      JSON.stringify({
        action,
        skillIds,
        assignment: "Inspect",
        reason: "fixture",
      }),
    );
  for (const id of ["ui", "data"])
    expect(select([id]).target?.config.skillIds).toEqual([id]);
  for (const ids of [
    ["required"],
    ["disabled"],
    ["unknown"],
    ["ui", "ui"],
    ["ui", "data", "test", "other"],
  ])
    expect(() => select(ids)).toThrow();
  for (const action of ["dispatch:bot-001", "check:verifier"])
    expect(() => select(["ui"], action)).toThrow();
});

it("recommends only enabled optional skills before dispatch and allows declining them all", () => {
  const s = fixture();
  s.input.task = JSON.stringify({
    title: "TypeScript API bug",
    description: "兼容",
  });
  const bot = s.input.workflow.agents.find((a) => a.id === "bot-002")!;
  const optional = {
    id: "pstack:principle-boundary-discipline",
    name: "boundary",
    onDemand: true,
    description: "validate",
    execution: { kind: "instructions" as const, text: "private skill body" },
  };
  bot.skills = [
    optional,
    { ...optional, id: "pstack:typescript-best-practices", enabled: false },
    { ...optional, id: "pstack:blast-radius", onDemand: false },
  ];
  const req = observe(s, "head", () => {})!;
  const parsed = req.parse(
    JSON.stringify({
      action: "dispatch:bot-002",
      skillIds: [],
      assignment: "Fix",
      reason: "No optional skills needed",
    }),
  );
  expect(parsed.recommendations).toEqual([
    { skillId: optional.id, reasons: ["issue: public boundary"] },
  ]);
  expect(req.prompt).toContain("issue: public boundary");
  expect(req.prompt).not.toContain("private skill body");
  expect(parsed.target?.config.skillIds).toEqual([]);
});
