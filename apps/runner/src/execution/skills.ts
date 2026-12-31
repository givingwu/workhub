import { readFileSync } from "node:fs";

import { type Attempt, type RunState, type StepDef } from "@workhub/contracts";
import { McpConnections } from "@workhub/runtime/mcp";

import { isAllowedCommand, resolveAgent } from "./agent-policy.ts";
import { ensureApproval } from "../approval/approval.ts";
import type { SkillPorts } from "./ports.ts";
export async function mcpCall(
  ports: SkillPorts,
  state: RunState,
  step: StepDef,
  attempt: Attempt,
  serverId: string,
  tool: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
) {
  const agent = resolveAgent(state, step);
  if (
    !agent.mcpBindings.some(
      (b) => b.serverId === serverId && b.tools.includes(tool),
    )
  )
    throw Error("MCP tool is outside the frozen agent binding");
  const spec = state.mcpServers.find((s) => s.id === serverId && s.enabled);
  if (!spec) throw Error("MCP server unavailable");
  let connection = ports.runMcp.get(state.id);
  if (!connection) {
    connection = new McpConnections(state.worktree!);
    ports.runMcp.set(state.id, connection);
  }
  const info = (await connection.tools(spec)).find((t) => t.name === tool);
  if (!info) throw Error("MCP tool missing");
  if (
    info.annotations?.readOnlyHint !== true &&
    !(await ensureApproval(
      ports,
      state,
      step,
      attempt,
      "Approve external MCP operation",
      {
        serverId,
        tool,
        arguments: args,
      },
    ))
  )
    return null;
  const before = await ports.repository.snapshot(state.id, state.worktree!);
  const start = Date.now();
  ports.journal.event(
    state,
    step.id,
    "mcp.started",
    `${serverId}.${tool}`,
    { serverId, tool, arguments: args },
    attempt.id,
  );
  let result: Awaited<ReturnType<McpConnections["call"]>>;
  try {
    result = await connection.call(spec, tool, args, signal);
  } catch (error) {
    ports.journal.artifact(
      state,
      attempt,
      "mcp-error",
      JSON.stringify({
        serverId,
        tool,
        durationMs: Date.now() - start,
        error: (error as Error).message,
        cancelled: signal.aborted,
        externalState: signal.aborted ? "unknown" : undefined,
      }),
    );
    ports.journal.event(
      state,
      step.id,
      "mcp.failed",
      (error as Error).message,
      { serverId, tool, externalState: "unknown" },
      attempt.id,
    );
    throw error;
  }
  ports.journal.artifact(
    state,
    attempt,
    "mcp",
    JSON.stringify(result, null, 2),
  );
  ports.journal.event(
    state,
    step.id,
    "mcp.called",
    `${serverId}.${tool}`,
    { serverId, tool, durationMs: Date.now() - start },
    attempt.id,
  );
  if (
    step.capabilityProfile !== "workspace-write" &&
    before !== (await ports.repository.snapshot(state.id, state.worktree!))
  )
    throw Error("Read-only MCP operation changed the worktree");
  return JSON.stringify(result);
}
export async function runSkill(
  ports: SkillPorts,
  state: RunState,
  step: StepDef,
  attempt: Attempt,
  id: string,
  signal: AbortSignal,
) {
  const agent = resolveAgent(state, step),
    skill = agent.skills.find((s) => s.id === id && s.enabled !== false);
  if (!skill) throw Error("Skill not found in frozen agent");
  const execution = skill.execution;
  if (
    !execution ||
    execution.kind === "instructions" ||
    execution.kind === "file"
  ) {
    const text =
      execution?.kind === "instructions"
        ? execution.text
        : execution?.kind === "file"
          ? readFileSync(execution.path, "utf8")
          : skill.description;
    ports.journal.artifact(state, attempt, "skill", text);
    ports.journal.event(
      state,
      step.id,
      "skill.executed",
      skill.name,
      { skillId: id, kind: execution?.kind || "instructions" },
      attempt.id,
    );
    return text;
  }
  if (execution.kind === "mcp") {
    const output = await mcpCall(
      ports,
      state,
      step,
      attempt,
      execution.serverId,
      execution.tool,
      execution.arguments,
      signal,
    );
    if (output !== null && !JSON.parse(output).isError)
      ports.monitor?.skill(state.id, agent.name, "mcp", id);
    return output;
  }
  if (!isAllowedCommand(agent, execution.argv))
    throw Error("Skill command is outside the agent allowlist");
  if (
    !(await ensureApproval(
      ports,
      state,
      step,
      attempt,
      "Approve executable skill",
      {
        skillId: id,
        argv: execution.argv,
      },
    ))
  )
    return null;
  const r = await ports.processes.run(state.id, execution.argv, {
    cwd: state.worktree!,
    signal,
    timeoutMs: agent.timeout * 60000,
    attemptId: attempt.id,
  });
  ports.journal.processArtifact(state, attempt, r.log);
  ports.journal.artifact(state, attempt, "skill", JSON.stringify(r));
  ports.journal.event(
    state,
    step.id,
    "skill.executed",
    skill.name,
    { skillId: id, argv: execution.argv, exitCode: r.code },
    attempt.id,
  );
  if (r.error) throw Error("Skill command failed: " + r.reason);
  if (r.code === 0) ports.monitor?.skill(state.id, agent.name, "command", id);
  return r.stdout;
}
