import { AiAdapter } from "../../packages/runtimes/src/ai.mts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Offline comparator only. Keep the normal planner, policy, tool and approval paths.

const bindings = JSON.parse(readFileSync(process.env.BENCH_BINDINGS!, "utf8"));
const run = AiAdapter.prototype.run;
AiAdapter.prototype.run = async function (input) {
  if (input.agent.id !== "main-agent") return run.call(this, input);
  const data = JSON.parse(input.prompt.split("\n").at(-1)!);
  const fix = bindings[JSON.parse(data.task).url];
  assert.ok(fix);
  const single = (role: string) => {
    const found = data.candidates.filter(
      (c: { role: string }) => c.role === role,
    );
    assert.equal(found.length, 1);
    return found[0].action;
  };
  const step =
    [
      single("ai.analysis"),
      "dispatch:" + fix,
      "check:verifier",
      single("ai.verification"),
    ][data.history.length] ?? (data.verdict === "pass" ? "finish" : "stop");
  const schema = structuredClone(input.schema) as {
    properties: { action: { enum: string[] } };
  };
  assert.ok(schema.properties.action.enum.includes(step), step);
  schema.properties.action.enum = [step];
  const result = await run.call(this, {
    ...input,
    schema,
    prompt:
      "Offline fixed sequence: research, preassigned fix, check, review, conclude. This turn must return " +
      step +
      ". Give a concrete task for this step.\n" +
      input.prompt,
  });
  assert.equal(JSON.parse(result.text).action, step);
  return result;
};
