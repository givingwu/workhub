import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";
import { fixture } from "../../../tests/fixtures/engine.ts";
import { type Task } from "./bank.ts";
import { type Ask, codeSchema } from "./model.ts";
import { judge, scenario } from "./judge.ts";

const verifier = fileURLToPath(
  new URL(
    "../../../apps/runner/src/verification/regression.mts",
    import.meta.url,
  ),
);
function context(t: Task, source: string) {
  return [
    t.spec,
    "Implement the complete pure synchronous JS module src/solve.js with named export solve, no imports. QuickJS. Only this file can be changed. Public [arguments, expected] pairs:",
    JSON.stringify(t.visible),
    "Current src/solve.js:",
    source,
  ].join("\n");
}
async function fix(ask: Ask, prompt: string) {
  const { source } = JSON.parse(
    await ask(
      prompt + "\nReturn only the complete module in the source field.",
      codeSchema,
      "fix",
    ),
  );
  if (typeof source !== "string" || !source.trim() || source.length > 16000)
    throw Error("Invalid module output");
  return source;
}
export async function trial(t: Task, arm: "direct" | "flow", ask: Ask) {
  let source = t.source;
  const candidates: string[] = [];
  const actions: string[] = [];
  let accepted = false;
  const diagnostics: string[] = [];
  if (arm === "direct") {
    let feedback = "";
    for (let i = 0; i < 2; i++) {
      actions.push("fix");
      source = await fix(ask, context(t, source) + feedback);
      candidates.push(source);
      const result = await judge(t, source, "visible");
      if (result.passed) {
        accepted = true;
        break;
      }
      feedback =
        "\nPublic test failed. Actual: " + JSON.stringify(result.actual);
    }
  } else {
    let cleanup: (() => Promise<void>) | undefined;
    let fault: unknown;
    try {
      const f = await fixture(
        {
          after(fn) {
            cleanup = fn;
          },
        },
        false,
        false,
        false,
        {
          source: t.source,
          spec: t.spec,
          command: [
            process.execPath,
            verifier,
            JSON.stringify(scenario(t.visible)),
          ],
        },
      );
      f.service.flow.ai.run = async (input) => {
        try {
          const role =
            input.agent.id === "main-agent"
              ? "plan"
              : input.write
                ? "fix"
                : input.schema
                  ? "review"
                  : "research";
          const prompt =
            input.prompt +
            "\nBenchmark adapter: full source supplied below. No filesystem tools available. The fix role returns a complete module via JSON; adapter saves it. Maximum two fixes. Use the verifier for public checks.\n" +
            context(t, source);
          let text: string;
          if (input.write) {
            if (candidates.length >= 2) throw Error("fix limit");
            source = await fix(ask, prompt);
            await writeFile(join(input.cwd, "src/solve.js"), source);
            candidates.push(source);
            text = "Updated src/solve.js";
          } else text = await ask(prompt, input.schema, role);
          if (
            role === "review" ||
            (role === "plan" && JSON.parse(text).action === "stop")
          ) {
            const answer = JSON.parse(text);
            diagnostics.push(
              (
                answer.reason ??
                answer.criteria
                  .map((c: { reason: string }) => c.reason)
                  .join(" ")
              ).slice(0, 480),
            );
          }
          actions.push(role === "plan" ? JSON.parse(text).action : role);
          return { text, raw: "eval", calls: [] };
        } catch (e) {
          fault = e;
          throw e;
        }
      };
      await f.start(await f.preview());
      let run = await f.wait();
      while (
        run.status === "approval" &&
        run.pending &&
        candidates.length < 2
      ) {
        await f.service.action(run, "approve", run.pending.digest, run);
        run = await f.wait();
      }
      if (fault) throw fault;
      const detail = await f.service.flowDetail(run);
      diagnostics.push(
        ...detail.assessments.map((a) => a.reason.slice(0, 240)),
      );
      accepted = detail.outcome === "pass" && detail.freshness === "current";
      if (run.status === "failed") console.error("Runner failed", actions);
    } finally {
      await cleanup?.();
    }
  }
  // Hidden outcomes never enter model context or control retries.
  const scores = [];
  for (const candidate of candidates) {
    const visible = (await judge(t, candidate, "visible")).passed;
    const hidden = (await judge(t, candidate, "hidden")).passed;
    scores.push({ visible, hidden, solved: visible && hidden });
  }
  return {
    actions,
    diagnostics,
    scores,
    accepted,
    solved: scores.at(-1)?.solved ?? false,
  };
}
