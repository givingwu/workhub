import type { RunExecutor } from "../execution/engine.mts";
import { evidenceExcerpt, safe } from "../reports/history.ts";
import { check } from "@workhub/contracts/errors";
import { digest } from "@workhub/agent/workflow";
import { configuration } from "./plan.ts";

export type RunView = Awaited<ReturnType<RunExecutor["view"]>>;
export interface ReportInput {
  criteria: string[];
  acceptancePlan?: ReturnType<typeof planFor>;
}

export const clean = (value: unknown) =>
  safe(value, 2500)
    .replace(/(?:\/Users\/|\/home\/|[a-z]:\\Users\\)[^\s]+/gi, "<local>")
    .replace(
      /(?:authorization|cookie|secret|password|api[_-]?key|token)\s*[:=].*/gi,
      "[redacted]",
    );
export function planFor(
  root: string,
  issue: { url: string; body?: string },
  criteria: string[],
  checks: { id: string; criterionIds: string[] }[],
) {
  const config = configuration(root, issue);
  const matching = config && digest(config.criteria) === digest(criteria);
  return criteria.map((expected, index) => {
    const id = "AC-" + (index + 1);
    const commands = checks.filter((c) => c.criterionIds.includes(id));
    return {
      id,
      expected,
      steps: matching ? (config.steps?.[index] ?? []) : [],
      checks: commands.map((c) => c.id),
    };
  });
}
// All rows are scoped to the persisted attempt and snapshot, including failures.
export function reportFor(r: ReportInput, s: RunView) {
  const plan: ReturnType<typeof planFor> =
    r.acceptancePlan ??
    r.criteria.map((expected, i) => ({
      id: "AC-" + (i + 1),
      expected,
      steps: [],
      checks: [],
    }));
  const attempts = s.attempts ?? [];
  const attemptIndex = new Map(
    attempts.map((attempt, index) => [attempt.id, index]),
  );
  const firstWrite = attempts.findIndex(
    (a) => a.definition?.capabilityProfile === "workspace-write",
  );
  return plan.map((row) => {
    const assessment = s.currentAssessments?.find(
      (a) => a.criterionId === row.id,
    );
    const observations = (s.evidence ?? [])
      .filter((e) => e.criterionId === row.id)
      .map((e) => {
        const index = attemptIndex.get(e.attemptId) ?? -1;
        return {
          id: e.id,
          check: e.checkId?.replace(s.id + "-", "") ?? "",
          attempt: e.attemptId ?? "",
          tree: e.snapshotId ?? "",
          before: firstWrite >= 0 && index >= 0 && index < firstWrite,
          passed: e.passed,
          exit: e.exitCode ?? null,
          output: clean(evidenceExcerpt(e.output, 2500)),
          at: e.collectedAt ?? "",
          artifacts: e.artifactIds ?? [],
          current:
            s.freshness === "current" &&
            e.snapshotId === s.checkSnapshot &&
            !!assessment?.evidenceIds?.includes(e.id),
        };
      });
    const outcome =
      s.status === "completed" && s.freshness === "current"
        ? assessment?.outcome
        : undefined;
    const result: "pass" | "fail" | "blocked" | "untested" =
      outcome === "pass" || outcome === "fail"
        ? outcome
        : s.freshness === "changed" ||
            s.freshness === "unknown" ||
            ["interrupted", "cancelled", "failed"].includes(s.status)
          ? "blocked"
          : "untested";
    return {
      ...row,
      expected: clean(row.expected),
      steps: row.steps.map(clean),
      result,
      reason: clean(assessment?.reason),
      manual: (s.manualAssessments ?? [])
        .filter((a) => a.criterionId === row.id)
        .map((a) => ({
          at: a.at,
          result: a.outcome,
          reason: clean(a.reason),
          current:
            s.freshness === "current" &&
            a.snapshotId === s.checkSnapshot &&
            a.inputHash === s.inputHash,
        })),
      observations,
    };
  });
}
export function requireVerified(
  r: ReportInput & {
    base: string;
    autoFix?: boolean;
    publishDraft?: boolean;
    publication?: { files: string[] };
  },
  s: RunView,
) {
  check(
    s.status === "completed" &&
      s.outcome === "pass" &&
      s.currentOutcome === "pass" &&
      s.freshness === "current" &&
      s.review?.outcome === "pass" &&
      s.verifiedSnapshot &&
      s.verifiedSnapshot === s.checkSnapshot &&
      s.acceptanceSnapshot === s.checkSnapshot &&
      s.baseCommit === r.base,
    "EVIDENCE",
  );
  if (r.autoFix || s.input?.workflow?.writeFiles) {
    check(
      r.autoFix === true &&
        r.publishDraft &&
        r.publication?.files?.length &&
        digest(r.publication.files) ===
          digest(s.input.workflow.writeFiles ?? []),
      "APPROVAL",
    );
  }
  const writes = s.attempts.filter(
    (a) => a.definition?.capabilityProfile === "workspace-write",
  );
  check(
    writes.length &&
      writes.every((w) =>
        s.approvals.some(
          (a) =>
            a.status === "approved" &&
            a.attemptId === w.id &&
            a.stepId === w.stepId &&
            a.decisionAt !== undefined &&
            a.decisionAt <= w.startedAt,
        ),
      ),
    "APPROVAL",
  );
  const lastWrite = s.attempts.lastIndexOf(writes.at(-1)!);
  const retests = new Set(
    s.attempts.slice(lastWrite + 1).map((attempt) => attempt.id),
  );
  const rows = reportFor(r, s);
  check(
    rows.length &&
      rows.every(
        (row) =>
          row.result === "pass" &&
          row.checks.length &&
          row.checks.every(
            (id) =>
              row.observations.some((e) => e.check === id && e.before) &&
              row.observations.some(
                (e) =>
                  e.check === id &&
                  e.passed &&
                  e.current &&
                  retests.has(e.attempt),
              ),
          ),
      ),
    "EVIDENCE",
  );
  return rows;
}
