import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { RunState } from "../../packages/contracts/src/agent/run-state.ts";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export function skillMetrics(run: RunState) {
  const decisions = new Map<string, Record<string, unknown>>();
  const logs = new Map<string, typeof run.events>();
  for (const event of run.events) {
    if (event.runId !== run.id) continue;
    const payload = record(event.payload);
    if (event.type === "react.decision" && typeof payload.target === "string")
      decisions.set(payload.target, payload);
    if (!event.attemptId || !event.type.startsWith("skill.")) continue;
    const rows = logs.get(event.attemptId) ?? [];
    rows.push(event);
    logs.set(event.attemptId, rows);
  }
  const attempts = run.attempts.flatMap((attempt) => {
    const decision = decisions.get(attempt.stepId);
    if (!decision || typeof decision.bot !== "string") return [];
    const agent = run.input.workflow.agents.find((a) => a.id === decision.bot);
    const optional = new Set(
      agent?.skills
        .filter((s) => s.onDemand && s.execution?.kind === "instructions")
        .map((s) => s.id),
    );
    const events = logs.get(attempt.id) ?? [];
    function ids(type: string) {
      return new Set(
        events
          .filter((e) => e.type === type)
          .map((e) => record(e.payload).skillId)
          .filter(
            (id): id is string => typeof id === "string" && optional.has(id),
          ),
      );
    }
    const selected = Array.isArray(decision.skillIds)
      ? new Set(decision.skillIds)
      : null;
    const recommended = Array.isArray(decision.recommendations)
      ? new Set(decision.recommendations.map((r) => record(r).skillId))
      : null;
    const loaded = ids("skill.loaded"),
      cited = ids("skill.cited");
    return [
      {
        step: attempt.stepId,
        attempt: attempt.attemptNo,
        bot: decision.bot,
        runtime: agent?.runtime,
        status: attempt.status,
        recommended: recommended?.size ?? null,
        selected: selected?.size ?? null,
        selectedFromRecommendations:
          selected && recommended
            ? [...selected].filter((id) => recommended.has(id)).length
            : null,
        loaded: loaded.size,
        unexpectedLoads: selected
          ? [...loaded].filter((id) => !selected.has(id)).length
          : null,
        missingLoads: selected
          ? [...selected].filter((id) => !loaded.has(id)).length
          : null,
        loadedWithCitation: [...loaded].filter((id) => cited.has(id)).length,
      },
    ];
  });
  return {
    id: run.id,
    coordinator: run.input.workflow.flowRuntime,
    status: run.status,
    outcome: run.outcome,
    attempts,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const paths = process.argv.slice(2);
  if (!paths.length) throw Error("Provide a local RunState JSON file");
  for (const path of paths)
    console.log(
      JSON.stringify(skillMetrics(JSON.parse(readFileSync(path, "utf8")))),
    );
}
