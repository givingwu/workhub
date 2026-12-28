import type { RunExecutor } from "../execution/engine.mts";
import type { ReportInput } from "../verification/acceptance.ts";
import { reportFor } from "../verification/acceptance.ts";

// A failed but attributable check counts as evidence, not as a pass.
export async function evidenceMetrics(
  engine:
    | {
        flow: Pick<RunExecutor, "view">;
        storage: { events(id: string): { type: string }[] };
      }
    | undefined,
  runs: Array<ReportInput & { status: string; flowId?: string }>,
) {
  const totals = { required: 0, traced: 0, repeats: 0, samples: 0 };
  for (const run of runs) {
    if (["running", "approval"].includes(run.status)) continue;
    const state =
      run.flowId && engine ? await engine.flow.view(run.flowId) : null;
    totals.samples++;
    if (!state || !engine) {
      totals.required += run.criteria?.length ?? 0;
      continue;
    }
    totals.repeats += engine.storage
      .events(state.id)
      .filter((e) => e.type === "react.repeated").length;
    const attempts = new Set(state.attempts.map((a) => a.id));
    for (const row of reportFor(run, state)) {
      if (state.input.criteria.find((c) => c.id === row.id)?.required === false)
        continue;
      totals.required++;
      if (state.freshness !== "current") continue;
      const checks = row.observations.filter(
        (e) =>
          e.current &&
          e.id &&
          e.tree &&
          attempts.has(e.attempt) &&
          e.artifacts.length,
      );
      if (
        row.checks.length
          ? row.checks.every((id) => checks.some((e) => e.check === id))
          : row.manual.some((m) => m.current && m.reason) || checks.length
      )
        totals.traced++;
    }
  }
  return totals;
}
