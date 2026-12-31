import type { Run } from "@/models/Workspace.model";

export type Criterion = NonNullable<Run["report"]>[number];
type Observation = Criterion["observations"][number];

export function compareChecks(row: Criterion) {
  const checks = new Set([
    ...row.checks,
    ...row.observations.map((o) => o.check),
  ]);
  return [...checks].map((check) => {
    const records = row.observations.filter((o) => o.check === check);
    const before = records.findLast((o) => o.before);
    const current = records.findLast((o) => o.current && !o.before);
    return { check, before, current };
  });
}

export function observedValue(item: Observation) {
  const output = item.output.trim();
  try {
    const parsed: unknown = JSON.parse(output);
    if (parsed && typeof parsed === "object" && "actual" in parsed) {
      return JSON.stringify(parsed.actual);
    }
  } catch {
    /* Plain text is the normal output for command checks. */
  }
  return output.split("\n")[0].slice(0, 160);
}
