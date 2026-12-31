import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { type RunState } from "@workhub/contracts";
import { observe } from "@workhub/agent";

import type { DispatchPorts } from "./ports.ts";
export async function decideNextStep(
  ports: DispatchPorts,
  state: RunState,
  signal: AbortSignal,
) {
  const before = await ports.repository.snapshot(state.id, state.worktree!);
  if (state.checkSnapshot && before !== state.checkSnapshot)
    throw Error("ReAct evidence is stale");
  ports.journal.validateEvidenceArtifacts(state);
  const stack = await ports.repository.stack(state.repoRoot, state.baseCommit);
  const request = observe(state, before, ports.journal.event, stack);
  if (!request) return;
  const { agent, prompt, schema, parse } = request;
  const attemptId = "dispatch-" + randomUUID();
  const attemptDir = join(ports.root, "runs", state.id, "attempts", attemptId);
  for (const skill of state.input.workflow.guidance?.skills ?? []) {
    ports.monitor?.skill(state.id, "FlowAgent", "loaded", skill.id);
    ports.journal.event(state, "workflow", "skill.loaded", skill.id, {
      skillId: skill.id,
      agentId: agent.id,
      kind: "instructions",
      attemptId,
    });
  }
  const result = await ports.ai.run({
    runId: state.id,
    attemptId,
    cwd: attemptDir,
    attemptDir,
    agent,
    gatewayTools: [],
    prompt,
    schema,
    signal,
    write: false,
    commands: [],
    servers: [],
    onEvent: (type, message, payload) =>
      ports.journal.event(state, "workflow", type, message, payload),
  });
  signal.throwIfAborted();
  ports.journal.processArtifact(state, undefined, result.processLog);
  ports.journal.artifact(state, undefined, "runtime", result.raw);
  if (before !== (await ports.repository.snapshot(state.id, state.worktree!)))
    throw Error("Read-only main Agent modified the checkout");
  const decision = parse(result.text);
  const target = decision.target;
  ports.journal.event(
    state,
    "workflow",
    "react.decision",
    (target
      ? (target.agentId || target.type) + " · " + target.title
      : decision.action) +
      ": " +
      decision.reason,
    {
      stack: request.stack,
      references: request.references,
      action: decision.action,
      target: target?.id,
      assignment: target?.title,
      bot: target?.agentId,
      recommendations: decision.recommendations,
      skillIds: target?.config.skillIds,
      reason: decision.reason,
    },
  );
  if (target)
    state.plan =
      (target.agentId ?? "System") +
      " · " +
      target.title +
      "\n\n" +
      decision.reason;
  if (decision.action === "stop") state.limitations.push(decision.reason);
  return target;
}
