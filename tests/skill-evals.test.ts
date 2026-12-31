import test from "node:test";
import assert from "node:assert/strict";
import { skillMetrics } from "../scripts/evals/skills.ts";

test("count each optional load once per attempt and keep retries and missing data distinct", () => {
  const skillId = "pstack:how";
  const event = (type: string, attemptId: string) => ({
    type,
    attemptId,
    runId: "run",
    payload: { skillId },
  });
  const run = {
    id: "run",
    input: {
      workflow: {
        agents: [
          {
            id: "fix",
            skills: [
              {
                id: skillId,
                onDemand: true,
                execution: { kind: "instructions" },
              },
            ],
          },
        ],
      },
    },
    attempts: ["a", "b", "c", "d"].map((id, i) => ({
      id,
      stepId: ["fix", "fix", "old", "declined"][i],
      attemptNo: i + 1,
    })),
    events: [
      {
        runId: "run",
        type: "react.decision",
        payload: {
          target: "fix",
          bot: "fix",
          recommendations: [{ skillId }],
          skillIds: [skillId],
        },
      },
      {
        runId: "run",
        type: "react.decision",
        payload: { target: "old", bot: "fix" },
      },
      event("skill.loaded", "a"),
      event("skill.loaded", "a"),
      event("skill.cited", "b"),
      {
        runId: "run",
        type: "react.decision",
        payload: {
          target: "declined",
          bot: "fix",
          recommendations: [{ skillId }],
          skillIds: [],
        },
      },
      event("skill.loaded", "d"),
      event("skill.cited", "d"),
      { ...event("skill.cited", "a"), runId: "different" },
    ],
  } as unknown as Parameters<typeof skillMetrics>[0];
  const [first, retry, old, declined] = skillMetrics(run).attempts;
  assert.equal(first.loaded, 1);
  assert.equal(first.selectedFromRecommendations, 1);
  assert.equal(first.loadedWithCitation, 0);
  assert.equal(retry.missingLoads, 1);
  assert.equal(retry.loadedWithCitation, 0);
  assert.equal(old.recommended, null);
  assert.equal(old.selected, null);
  assert.equal(declined.selectedFromRecommendations, 0);
  assert.equal(declined.unexpectedLoads, 1);
  assert.equal(declined.loadedWithCitation, 1);
});
