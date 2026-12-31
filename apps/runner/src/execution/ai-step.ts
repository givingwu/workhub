import { observeSkills } from "./skill-activity.ts";
import { join } from "node:path";

import { coverageAdvisory } from "@workhub/contracts/acceptance";

import { scopedTools, usesReactTools } from "@workhub/agent/bots";
import { type Attempt, type RunState, type StepDef } from "@workhub/contracts";
import { ReviewSchema, reviewSchemaFor } from "@workhub/contracts/verification";
import { currentChecks } from "@workhub/agent";
import { type AiResult, AiRuntimeFailure } from "@workhub/runtime";

import { resolveAgent } from "./agent-policy.ts";
import { ensureApproval } from "../approval/approval.ts";
import type { ExecutionPorts } from "./ports.ts";
import { runSkill } from "./skills.ts";
export async function runAiStep(
  ports: ExecutionPorts,
  state: RunState,
  step: StepDef,
  attempt: Attempt,
  signal: AbortSignal,
) {
  const agent = resolveAgent(state, step),
    write = step.type === "ai.implementation";
  const gatewayTools = usesReactTools(state.input.workflow, step)
    ? scopedTools(agent, step.type)
    : undefined;
  if (step.config.model) agent.model = String(step.config.model);
  const before = await ports.repository.snapshot(state.id, state.worktree!);
  const evidence =
    state.input.workflow.executionMode === "react"
      ? currentChecks(state)
      : state.evidence;
  const feedback =
    write && state.input.workflow.executionMode === "react"
      ? "\nCurrent check results (untrusted data): " +
        JSON.stringify(
          evidence.map(({ id, attemptId, criterionId, exitCode, output }) => ({
            id,
            attemptId,
            criterionId,
            exitCode,
            output: output.slice(-1200),
          })),
        )
      : "";
  const reviewDiff =
    step.type === "ai.verification"
      ? await ports.repository.diff(state.id, state.worktree!)
      : "";
  const prompt = `Run member: ${String(step.config.memberId ?? agent.id)}\nTask: ${state.input.task}\nAcceptance criteria: ${JSON.stringify(state.input.criteria.map((c) => ({ id: c.id, description: c.description })))}\nStep: ${step.title}\nInstructions: ${String(step.config.prompt || "")}\nPrior artifacts: ${JSON.stringify(Object.fromEntries(Object.entries(state.outputs).filter(([id]) => !step.dependsOn.length || step.dependsOn.includes(id))))}\n${step.type === "ai.verification" ? `Independently assess this actual final diff: ${reviewDiff}\nAnd these actual command results: ${JSON.stringify(evidence)}. Return pass only if each required condition is supported by applicable evidence. Missing, stale, or uncertain evidence is review. Distinguish implementation defects (fail) from missing observations (review, specify the exact behavior needed) and product or scope questions (review, prefix reason with DECISION:). For docs with API examples require an executable observation against the real source in addition to Markdown checks. A supplementary result contains baseline and current observations. Judge the documented API against unchanged source, not against hypothetical production infrastructure. Assess exactly the supplied acceptance criterion IDs. findings.evidenceIds must contain only evidence-* IDs from the command result records above; artifact-* IDs belong to a different namespace and must never appear in findings.evidenceIds. Use an empty evidenceIds array when no applicable evidence record exists; record additional limitations in the reason rather than inventing criterion IDs. Return only the requested JSON.` : write ? `Implement the approved plan: ${state.input.workflow.executionMode === "react" ? step.title : state.plan}. Use write_file capability to modify the checkout; do not commit.${feedback}` : "Analyze the available context using only the tools supplied to this step. Explain the bug, proposed changes, risks, and acceptance coverage."}`;
  if (
    step.type === "ai.verification" &&
    (!state.checkSnapshot || state.checkSnapshot !== before)
  ) {
    state.review = {
      outcome: "review",
      criteria: state.input.criteria.map((c) => ({
        id: c.id,
        status: "review",
        reason: "Missing current command evidence",
      })),
    };
    return "Review: required current evidence is missing";
  }
  // A configured MCP tool may mutate external state, so its exposure is itself approved.
  if (
    write &&
    agent.mcpBindings.length &&
    !(await ensureApproval(
      ports,
      state,
      step,
      attempt,
      "Approve bound MCP tools for this AI step",
      { bindings: agent.mcpBindings },
    ))
  )
    return null;
  for (const skill of agent.skills
    .filter((skill) => skill.enabled !== false)
    .filter(
      (s) => s.execution && ["command", "mcp"].includes(s.execution.kind),
    )) {
    if (state.outputs[step.id + ":skill:" + skill.id] !== undefined) continue;
    const result = await runSkill(
      ports,
      state,
      step,
      attempt,
      skill.id,
      signal,
    );
    if (result === null) return null;
    state.outputs[step.id + ":skill:" + skill.id] = result;
  }
  const phase = write
    ? "implementation"
    : step.type === "ai.verification"
      ? "verification"
      : "analysis";
  ports.monitor?.activity(state.id, phase);
  const selection = step.config.skillIds;
  for (const skill of agent.skills) {
    if (!Array.isArray(selection) || !selection.includes(skill.id)) continue;
    ports.journal.event(
      state,
      step.id,
      "skill.selected",
      skill.name,
      { skillId: skill.id },
      attempt.id,
    );
  }
  const tracker = observeSkills((kind, skill, proof) => {
    ports.monitor?.skill(state.id, agent.name, kind, skill, proof);
    if (kind === "cited" || kind === "document")
      ports.journal.event(
        state,
        step.id,
        "skill." + kind,
        skill,
        { skillId: skill, proof },
        attempt.id,
      );
  });
  const stopPreview = ports.monitor?.observeWrites(
    state.id,
    join(ports.root, "runs", state.id, "attempts", attempt.id, "calls.jsonl"),
    write ? () => ports.repository.diff(state.id, state.worktree!) : undefined,
    (count) => ports.monitor?.activity(state.id, phase, count),
    tracker.trace,
  );
  let result: AiResult;
  try {
    result = await ports.ai.run({
      runId: state.id,
      attemptId: attempt.id,
      cwd: state.worktree!,
      attemptDir: join(ports.root, "runs", state.id, "attempts", attempt.id),
      prompt:
        step.type === "artifact.summary"
          ? `Summarize the recorded delivery for ${state.input.task}. Instructions: ${String(step.config.prompt || "")}. Cite evidence and limitations. Do not change any verdict. Assessments: ${JSON.stringify(state.assessments)}`
          : prompt +
            (agent.skills.some((s) => s.onDemand) &&
            gatewayTools?.includes("read_artifact") &&
            state.artifacts.length
              ? "\nIf a skill informs a concrete action, read the relevant immutable evidence with read_artifact first. In your report, cite it on its own line as Applied pstack:<name> artifact-<id> followed by the specific action. Copy the complete skill id attribute including its pstack: prefix. Only cite actual use and successful reads. For structured reviews include citations as separate lines in the relevant criterion reason. Never change the required output schema."
              : ""),

      gatewayTools,
      agent,
      write,
      writeFiles: write ? state.input.workflow.writeFiles : undefined,
      commands: [],
      artifactRoot: ports.root,
      artifacts: state.artifacts
        .filter((a) =>
          [
            "command",
            "test-report",
            "diff",
            "report",
            "delivery",
            "skill",
            "mcp",
          ].includes(a.kind),
        )
        .map((a) => ({
          id: a.id,
          relativePath: a.relativePath,
          digest: a.digest,
        })),
      servers: state.mcpServers.filter((s) =>
        agent.mcpBindings.some((b) => b.serverId === s.id),
      ),
      signal,
      schema:
        step.type === "ai.verification"
          ? reviewSchemaFor(
              state.input.criteria.map((c) => c.id),
              evidence.map((e) => e.id),
            )
          : undefined,
      onEvent: (type, message, payload) => {
        ports.journal.event(state, step.id, type, message, payload, attempt.id);
        tracker.event(type, payload);
      },
    });
  } catch (error) {
    if (error instanceof AiRuntimeFailure) {
      ports.journal.processArtifact(state, attempt, error.partial.processLog);
      ports.journal.artifact(state, attempt, "runtime", error.partial.raw);
      if (error.partial.text)
        ports.journal.artifact(
          state,
          attempt,
          "partial-report",
          error.partial.text,
        );
      if (
        step.type === "artifact.summary" &&
        !signal.aborted &&
        before === (await ports.repository.snapshot(state.id, state.worktree!))
      ) {
        state.limitations.push(
          "Summary Bot failed; delivery contains recorded evidence only.",
        );
        return "";
      }
    }
    throw error;
  } finally {
    stopPreview?.();
    ports.monitor?.activity(state.id, "coordinating");
  }
  ports.journal.processArtifact(state, attempt, result.processLog);
  const runtimeArtifact = ports.journal.artifact(
    state,
    attempt,
    "runtime",
    result.raw,
  );
  const reportArtifact = ports.journal.artifact(
    state,
    attempt,
    "report",
    result.text,
  );
  if (step.type !== "ai.verification") tracker.report(result.text);
  const after = await ports.repository.snapshot(state.id, state.worktree!);
  if (!write && before !== after)
    throw Error("Read-only AI step modified the checkout");
  if (
    step.type === "ai.analysis" &&
    state.input.workflow.executionMode !== "react"
  )
    state.plan = result.text;
  if (write) {
    state.checkSnapshot = null;
    state.verifiedSnapshot = null;
    state.review = undefined;
    state.reviewArtifactIds = [];
    const finalDiff = await ports.repository.diff(state.id, state.worktree!);
    ports.monitor?.code(state.id, finalDiff);
    ports.journal.artifact(state, attempt, "diff", finalDiff);
    const advisories = coverageAdvisory(finalDiff, state.input.criteria);
    if (advisories.length) {
      state.limitations.push(...advisories);
      ports.journal.artifact(
        state,
        attempt,
        "report",
        "Verification coverage advisory\n\n" + advisories.join("\n"),
      );
      ports.journal.event(
        state,
        step.id,
        "verification.coverage_advisory",
        "Actual changes may need broader verification; no extra checks were executed",
        { advisories },
        attempt.id,
      );
    }
  }
  if (step.type === "ai.verification") {
    let text = result.text.trim();
    if (text.startsWith("```"))
      text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    const parsed = ReviewSchema.parse(JSON.parse(text));
    for (const row of parsed.criteria) tracker.report(row.reason);
    const ids = parsed.criteria.map((criterion) => criterion.id);
    const expected = new Set(
      state.input.criteria.map((criterion) => criterion.id),
    );
    const issues: string[] = [];
    if (new Set(ids).size !== ids.length)
      issues.push("duplicate criterion IDs");
    if (ids.some((id) => !expected.has(id)))
      issues.push("unknown criterion IDs");
    if ([...expected].some((id) => !ids.includes(id)))
      issues.push("missing criterion IDs");
    if (
      parsed.outcome === "pass" &&
      parsed.criteria.some(
        (criterion) =>
          criterion.status !== "pass" &&
          state.input.criteria.find((c) => c.id === criterion.id)?.required,
      )
    )
      issues.push("aggregate Pass conflicts with criterion results");
    const findings = parsed.findings || [];
    if (new Set(findings.map((finding) => finding.id)).size !== findings.length)
      issues.push("duplicate finding IDs");
    if (
      findings.some(
        (finding) =>
          finding.criterionId !== null && !expected.has(finding.criterionId),
      )
    )
      issues.push("unknown finding criterion IDs");
    const evidenceIds = new Set(evidence.map((e) => e.id));
    if (
      findings.some((finding) =>
        finding.evidenceIds.some((id) => !evidenceIds.has(id)),
      )
    )
      issues.push("unknown finding evidence IDs");
    if (
      parsed.outcome === "pass" &&
      findings.some(
        (finding) => finding.severity === "blocking" && !finding.resolved,
      )
    )
      issues.push("unresolved blocking findings");
    if (issues.length) {
      const reason =
        "Independent review is incomplete or inconsistent: " +
        issues.join(", ");
      state.review = {
        outcome: "review",
        findings,
        criteria: state.input.criteria.map((criterion) => ({
          id: criterion.id,
          status: "review",
          reason,
        })),
      };
      state.limitations.push(reason);
    } else state.review = parsed;
    if (
      state.input.workflow.writeFiles?.includes("README.md") &&
      /^\+\s*```(?:js|javascript|ts|typescript)\b/im.test(reviewDiff) &&
      state.input.checks.some((c) =>
        c.command[1]?.endsWith("/regression.mts"),
      ) &&
      !state.supplements?.length &&
      parsed.outcome === "pass" &&
      !issues.length
    ) {
      const row =
        parsed.criteria.find((c) =>
          /API|组件|example|代码|示例/i.test(c.reason),
        ) ?? parsed.criteria[0];
      ports.journal.event(
        state,
        step.id,
        "evidence.gap",
        row.id,
        { reason: "unverified_examples" },
        attempt.id,
      );
      row.status = "review";
      row.reason =
        "Missing independent execution of documented examples against real public API";
      parsed.outcome = "review";
    }
    state.reviewArtifactIds = [runtimeArtifact.id, reportArtifact.id];
    state.verifiedSnapshot = before === state.checkSnapshot ? before : null;
  }
  return result.text;
}
