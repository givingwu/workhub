import type {
  RunState,
  Event,
  Artifact,
} from "@workhub/contracts/contracts.mts";

function payload(event?: Event) {
  return (event?.payload ?? {}) as Record<string, unknown>;
}

interface Cycle {
  cycle: number;
  resolvedAction: string;
  resolvedStepId?: string;
  assignment?: { id: string; agentId?: string; title?: string };
  approvalId?: string;
  executedAttemptId?: string;
  startedAt: string;
  endedAt?: string | null;
  reason?: string;
  directive?: string;
  overrideReason?: string;
  overriddenByPolicy?: boolean;
  actionFailed?: boolean;
  stack?: unknown;
  references?: unknown;
}
export interface Timeline extends RunState {
  reactCycles?: Cycle[];
  observationFrames?: Array<{
    cycle: number;
    snapshotId?: unknown;
    aggregateOutcome?: unknown;
  }>;
}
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
        output: safe(e.output, 600),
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
            /^(step\.|check\.|tool\.called|skill\.loaded|path\.recorded|approval\.)/.test(
              l.type,
            ),
        )
        .map((l) => ({
          at: l.at,
          type: l.type,
          detail:
            l.type === "skill.loaded"
              ? safe(payload(l).skillId)
              : l.type === "tool.called"
                ? safe([payload(l).name, payload(l).status].join(" "))
                : undefined,
        })),
    });
  }
  return { decisions, assignments, attempts };
}

// Adapt dynamic dispatch IDs to the stable action labels used by the timeline.
// Keep each decision and attempt distinct, including rejected assignments.
export function publicState(state: RunState): Timeline {
  const workflow = state.input.workflow;
  if (workflow.executionMode !== "react") return state;
  const labels = new Map<string, string>(),
    counts = new Map<string, number>(),
    attempts = [],
    reactCycles = [],
    observationFrames = [];
  let observation;
  for (const event of state.events ?? []) {
    if (event.type === "react.observed") observation = event;
    if (
      ["react.repeated", "react.human_required", "react.exhausted"].includes(
        event.type,
      )
    ) {
      const cycle: number = reactCycles.length + 1;
      reactCycles.push({
        cycle,
        resolvedAction: "otherwise",
        reason: event.message,
        startedAt: event.at,
        endedAt: event.at,
      });
      observationFrames.push({
        cycle,
        snapshotId: payload(observation).snapshot,
        aggregateOutcome: observation?.message,
      });
    }
    if (event.type !== "react.decision") continue;
    const { target, bot, action, assignment, reason } = event.payload as Record<
      string,
      string
    >;
    const cycle: number = reactCycles.length + 1;
    const label =
      action === "check:verifier"
        ? "verify"
        : workflow.agents?.find((a) => a.id === bot)?.role;
    const gate = state.approvals?.findLast((a) => a.stepId === target);
    const raw = state.attempts.find((a) => a.stepId === target);
    const executed =
      raw &&
      state.events.some(
        (e) => e.type === "step.started" && e.attemptId === raw.id,
      );
    if (label) {
      labels.set(target, label);

      if (executed) {
        counts.set(label, (counts.get(label) || 0) + 1);
        attempts.push({ ...raw, stepId: label, attemptNo: counts.get(label)! });
      }
    }
    observationFrames.push({
      cycle,
      snapshotId: payload(observation).snapshot,
      aggregateOutcome: observation?.message,
    });
    reactCycles.push({
      cycle,
      reason,
      assignment: label
        ? { id: label, agentId: bot, title: assignment }
        : undefined,
      stack: payload(event).stack,
      references: payload(event).references,
      resolvedAction: action,
      resolvedStepId: label,
      directive: assignment,
      startedAt: event.at,
      endedAt: target ? raw?.endedAt : event.at,
      approvalId: gate?.id,
      executedAttemptId: executed ? raw.id : undefined,
    });
  }
  return {
    ...state,
    attempts,
    reactCycles,
    observationFrames,
    approvals: state.approvals.map((a) => ({
      ...a,
      stepId: labels.get(a.stepId) || a.stepId,
    })),
  };
}
