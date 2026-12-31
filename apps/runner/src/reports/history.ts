import type { Artifact, Event } from "@workhub/contracts";

import { payload, type Timeline } from "./timeline.ts";
export { publicState, type Timeline } from "./timeline.ts";
// Only project public fields. Never serialize raw decision artifacts, process logs or event payloads.
export const safe = (text: unknown, max = 1800) =>
  String(text ?? "")
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "")
    .replace(/https?:\/\/[^\s/@]+@/g, "https://[redacted]@")
    .replace(
      /(?:Bearer\s+|(?:password|token|api[_-]?key)\s*[:=]\s*)\S+/gi,
      "[redacted]",
    )
    .replace(/(?:glpat-|gh[pousr]_|github_pat_|sk-)[\w-]{10,}/g, "[redacted]")
    .slice(0, max);
// Keep both observations visible even when the loader inventory fills the excerpt.
export function evidenceExcerpt(output: string, limit: number) {
  if (typeof output !== "string") return "";
  const boundary = output.indexOf("\nCurrent: ");
  if (boundary < 0 || !output.startsWith("Baseline ") || output.length <= limit)
    return safe(output, limit);
  const size = Math.floor((limit - 3) / 2);
  return (
    safe(output.slice(0, boundary), size) +
    " …\n" +
    safe(output.slice(boundary + 1), size)
  );
}
export function history(
  state: Timeline,
  logs: Event[] = [],
  readReport: (item: Artifact) => string | null = () => null,
) {
  const workflow = state.input.workflow,
    steps = workflow.steps ?? [];
  const decisions = [],
    assignments = [],
    attempts = [];
  const all = state.attempts || [];
  const cycles = state.reactCycles || [];
  const deciders = all.filter((a) => a.stepId === "react-decide");
  const ids = new Map<
    string,
    {
      id: string | null;
      task: string;
      decisionId: string;
      botId: string | null;
      botVersion: number | null;
    }
  >();
  for (const [index, c] of cycles.entries()) {
    const decisionId = state.id + ":decision:" + c.cycle;
    const step = c.assignment ?? steps.find((s) => s.id === c.resolvedStepId);
    const assignmentId = step ? decisionId + ":task" : null;
    const gate = state.approvals?.find((g) => g.id === c.approvalId);
    const obs = state.observationFrames?.find((o) => o.cycle === c.cycle);
    const decision = {
      id: decisionId,
      runId: state.id,
      cycle: c.cycle,
      action: c.resolvedAction,
      reason: safe(c.overrideReason || c.reason),
      at: c.startedAt,
      ended: c.endedAt,
      assignmentId,
      gate: gate?.status || (c.overriddenByPolicy ? "blocked" : "allowed"),
      approvalId: gate?.id,
      tree: obs?.snapshotId,
      observed: obs?.aggregateOutcome,
      stack: c.stack,
      references: c.references,
    };
    decisions.push(decision);
    if (!step) continue;
    // Flowtory attaches executedAttemptId after Act returns. During Act and after a
    // crash use the actual step in this decision's interval, never the gate attempt.
    const start = all.indexOf(deciders[index]),
      end = deciders[index + 1] ? all.indexOf(deciders[index + 1]) : all.length;
    const matching = c.executedAttemptId
      ? all.filter((a) => a.id === c.executedAttemptId)
      : start < 0
        ? []
        : all.slice(start + 1, end).filter((a) => a.stepId === step.id);
    const assignment = {
      id: assignmentId,
      decisionId,
      stepId: step.id,
      botId: step.agentId || null,
      botVersion:
        workflow.agents?.find((a) => a.id === step.agentId)?.version ?? null,
      task: safe(c.directive || step.title),
      memberId: matching[0]?.definition?.config.memberId as string | undefined,
      attemptIds: matching.map((a) => a.id),
    };
    assignments.push(assignment);
    for (const a of matching) ids.set(a.id, assignment);
  }
  for (const a of all) {
    if (a.stepId === "react-decide") continue;
    const task = ids.get(a.id);
    const evidence = (state.evidence ?? [])
      .filter((e) => e.attemptId === a.id)
      .map((e) => ({
        id: e.id,
        criterionId: e.criterionId,
        checkId: e.checkId,
        tree: e.snapshotId,
        passed: e.passed,
        exitCode: e.exitCode,
        artifactIds: e.artifactIds,
        at: e.collectedAt,
        output: evidenceExcerpt(
          e.output,
          e.checkId?.startsWith(state.id + "-supplement-") ? 4800 : 600,
        ),
      }));
    const artifacts = (state.artifacts ?? []).filter(
      (f) =>
        f.attemptId === a.id &&
        ["report", "diff", "command", "test-report", "delivery"].includes(
          f.kind,
        ),
    );
    const report = artifacts.find(
      (f) => f.kind === "report" && f.size < 100000,
    );
    const diff = artifacts.find((f) => f.kind === "diff");
    let patch = "",
      patchError;
    if (diff) {
      if (diff.size > 100000) patchError = "oversize";
      else
        try {
          const text = readReport(diff);
          if (typeof text !== "string") throw Error();
          patch = safe(text, 100000);
        } catch {
          patchError = "unreadable";
        }
    } else if (a.stepId === "fix") patchError = "missing";
    const decision = decisions.find((d) => d.id === task?.decisionId);
    // Input IDs are the immutable artifact inventory at dispatch, not proof an agent opened a file.
    const refs = new Set(a.inputRefs ?? []);
    const sources: Array<
      Pick<Artifact, "id" | "kind"> & {
        attemptId: string;
        stepId: string;
        number: number;
      }
    > = attempts.flatMap((prior) =>
      prior.artifacts
        .filter((f) => refs.has(f.id))
        .map((f) => ({
          ...f,
          attemptId: prior.id,
          stepId: prior.stepId,
          number: prior.number,
        })),
    );
    const previous:
      | { id: string; number: number; evidence: typeof evidence }
      | undefined = attempts.findLast(
      (prior) => prior.stepId === "verify" && prior.status === "succeeded",
    );
    const previousChecks =
      previous?.evidence.filter((e) =>
        e.artifactIds?.some((id) => refs.has(id)),
      ) ?? [];
    const input: {
      task?: string;
      tree?: unknown;
      botId?: string | null;
      botVersion?: number | null;
      checks?: string[];
      sources: typeof sources;
      priorCheck: {
        attemptId: string;
        number: number;
        evidence: typeof evidence;
      } | null;
    } = {
      task: task?.task,
      tree: decision?.tree,
      botId: task?.botId,
      botVersion: task?.botVersion,
      checks:
        a.stepId === "verify"
          ? state.input.checks?.map((c) => c.id)
          : undefined,
      sources,
      priorCheck:
        previous && previousChecks.length
          ? {
              attemptId: previous.id,
              number: previous.number,
              evidence: previousChecks,
            }
          : null,
    };
    let summary = "";
    if (report) {
      try {
        const text = readReport(report);
        if (a.stepId === "review") {
          const review: {
            criteria: { id: string; status: string; reason: string }[];
          } = JSON.parse(text ?? "");
          summary = review.criteria
            .map((c) => c.id + " · " + c.status + " · " + c.reason)
            .join("\n");
        } else if (["research", "fix"].includes(a.stepId)) summary = text ?? "";
      } catch {
        summary = "";
      }
    }
    attempts.push({
      id: a.id,
      assignmentId: task?.id,
      stepId: a.stepId,
      number: a.attemptNo,
      status: a.status,
      started: a.startedAt,
      ended: a.endedAt,
      error: safe(a.error || a.terminationReason),
      inputRefs: a.inputRefs,
      input,
      patchError,
      patchBytes: diff?.size,
      summary: safe(summary),
      patch,
      evidence,
      artifacts: artifacts.map(({ id, kind }) => ({ id, kind })),
      logs: logs
        .filter(
          (l) =>
            l.attemptId === a.id &&
            /^(bot\.|evidence\.(supplement|gap)|step\.|check\.|tool\.called|skill\.(selected|loaded|document|cited)|path\.recorded|approval\.)/.test(
              l.type,
            ),
        )
        .map((l) => ({
          at: l.at,
          type: l.type,
          detail: l.type.startsWith("skill.")
            ? safe(
                [payload(l).skillId, payload(l).proof]
                  .filter(Boolean)
                  .join(" · "),
              )
            : l.type === "tool.called"
              ? safe([payload(l).name, payload(l).status].join(" "))
              : undefined,
        })),
    });
  }
  const team = state.team?.map((member) => ({
    ...member,
    responsibility: safe(member.responsibility),
    released: !!state.endedAt,
    releaseReason: state.endedAt ? state.status : undefined,
  }));
  return { decisions, assignments, attempts, team };
}

// Adapt dynamic dispatch IDs to the stable action labels used by the timeline.
// Keep each decision and attempt distinct, including rejected assignments.
