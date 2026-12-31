import { randomUUID } from "node:crypto";

import { type RunState } from "@workhub/contracts";
import { assess, outcome } from "@workhub/agent/verification";

import { attachMember } from "./agent-policy.ts";
import { runAiStep } from "./ai-step.ts";
import { ensureApproval } from "../approval/approval.ts";
import { runChecks } from "./checks.ts";
import { decideNextStep } from "./dispatch.ts";
import type { ExecutionPorts } from "./ports.ts";
export async function executeRun(
  ports: ExecutionPorts,
  state: RunState,
  signal: AbortSignal,
) {
  if (!state.worktree) {
    state.status = "running";
    ports.journal.event(
      state,
      "workflow",
      "checkout.started",
      "Creating isolated checkout at confirmed commit",
    );
    state.worktree = await ports.repository.checkout(
      state.id,
      state.repoRoot,
      state.baseCommit,
      signal,
    );
    state.checkout = {
      id: "checkout-" + randomUUID(),
      projectId: state.projectId,
      runId: state.id,
      resolvedCommit: state.baseCommit,
      worktreePath: state.worktree,
    };
    ports.journal.event(
      state,
      "workflow",
      "checkout.completed",
      "Checkout created",
      state.checkout,
    );
  }
  state.status = "running";
  if (
    state.input.workflow.executionMode !== "react" ||
    state.input.workflow.steps.length
  )
    throw Error("Legacy run is read-only");
  while (true) {
    signal.throwIfAborted();
    const step =
      state.attempts.find((a) => a.status === "waiting")?.definition ??
      (await decideNextStep(ports, state, signal));
    if (!step) break;
    let attempt = state.attempts.find(
      (a) => a.stepId === step.id && a.status === "waiting",
    );
    if (!attempt) {
      const member = step.agentId ? attachMember(state, step) : undefined;
      attempt = {
        id: "attempt-" + randomUUID(),
        definition: structuredClone(step),

        stepId: step.id,
        attemptNo:
          state.attempts.filter((a) => a.stepId === step.id).length + 1,
        status: "running",
        startedAt: new Date().toISOString(),
        endedAt: null,
        inputRefs: step.dependsOn.length
          ? state.attempts
              .filter((a) => step.dependsOn.includes(a.stepId))
              .flatMap((a) => a.outputRefs)
          : state.artifacts.map((a) => a.id),
        outputRefs: [],
      };
      state.attempts.push(attempt);
      if (member)
        ports.journal.event(
          state,
          step.id,
          member.reused ? "bot.reused" : "bot.created",
          member.id,
          { ...member, assignment: step.title },
          attempt.id,
        );
      if (step.agentId)
        ports.journal.event(
          state,
          step.id,
          "react.dispatched",
          step.agentId + " · " + step.title,
          { bot: step.agentId, type: step.type },
          attempt.id,
        );
    } else attempt.status = "running";
    ports.journal.event(
      state,
      step.id,
      "step.prepared",
      step.title,
      {
        definition: attempt.definition || step,
        detourNumber: attempt.detourNumber,
      },
      attempt.id,
    );
    if (step.type === "ai.implementation") {
      if (
        !(await ensureApproval(
          ports,
          state,
          step,
          attempt,
          step.agentId + " · " + step.title,
          {
            step,
            criteria: state.input.criteria,
            checks: state.input.checks,
            plan: state.plan,
            files: state.input.workflow.writeFiles,
          },
          true,
        ))
      )
        return;
      state.review = undefined;
      state.reviewArtifactIds = [];
      state.verifiedSnapshot = null;
    }
    attempt.startedAt = new Date().toISOString();
    ports.journal.event(
      state,
      step.id,
      "step.started",
      step.title,
      undefined,
      attempt.id,
    );
    // Commands come exclusively from the operator-confirmed check plan.
    let output: string | null;
    if (step.type === "command.check")
      output = await runChecks(ports, state, step, attempt, signal);
    else if (
      ["ai.implementation", "ai.analysis", "ai.verification"].includes(
        step.type,
      )
    )
      output = await runAiStep(ports, state, step, attempt, signal);
    else throw Error("Unsupported assignment");
    if (output === null) return;
    if (signal.aborted) throw Error("Cancelled");
    state.outputs[step.id] = output;
    if (!attempt.pathRecorded) {
      ports.journal.recordPath(state, step, attempt);
      attempt.pathRecorded = true;
    }
    attempt.status = "succeeded";
    attempt.endedAt = new Date().toISOString();
    state.cursor++;
    ports.journal.event(
      state,
      step.id,
      "step.completed",
      step.title,
      undefined,
      attempt.id,
    );
  }
  if (
    state.checkSnapshot &&
    state.checkSnapshot !==
      (await ports.repository.snapshot(state.id, state.worktree!))
  ) {
    state.checkSnapshot = null;
    state.verifiedSnapshot = null;
    state.limitations.push(
      "The checkout changed after its verification; existing evidence no longer applies.",
    );
  }
  try {
    ports.journal.validateEvidenceArtifacts(state);
  } catch {
    state.checkSnapshot = null;
    state.verifiedSnapshot = null;
    state.limitations.push(
      "Evidence artifact integrity could not be confirmed at completion.",
    );
  }
  state.assessments = assess(state);
  state.outcome = outcome(state, state.assessments);
  state.status = "completed";
  state.endedAt = new Date().toISOString();
  ports.journal.event(
    state,
    "workflow",
    "run.completed",
    "Run ended with " + state.outcome,
    {
      outcome: state.outcome,
    },
  );
}
/** A human observation never resumes execution or changes frozen inputs or historical verdicts. */
