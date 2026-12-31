import { randomUUID } from "node:crypto";
import { scopedTools } from "@workhub/agent/bots";
import { type AgentDef, type RunState, type StepDef } from "@workhub/contracts";

export function resolveAgent(state: RunState, step: StepDef) {
  const agent = state.input.workflow.agents.find((a) => a.id === step.agentId);
  if (!agent) throw Error("Missing frozen agent: " + step.agentId);
  const frozen = structuredClone(agent);
  // A step may tighten its frozen agent's timeout, but cannot raise that contract limit.
  frozen.timeout = Math.min(
    frozen.timeout,
    step.timeoutMinutes ?? frozen.timeout,
  );
  frozen.skills = frozen.skills.filter((skill) => skill.enabled !== false);
  const selected = step.config.skillIds;
  if (selected !== undefined) {
    const optional = frozen.skills.filter(
      (s) => s.onDemand && s.execution?.kind === "instructions",
    );
    if (
      !Array.isArray(selected) ||
      selected.length > 3 ||
      new Set(selected).size !== selected.length ||
      selected.some((id) => !optional.some((s) => s.id === id))
    )
      throw Error("Invalid frozen skill selection");
    frozen.skills = frozen.skills.filter(
      (skill) => !optional.includes(skill) || selected.includes(skill.id),
    );
  }
  for (const skill of frozen.skills)
    if (skill.execution?.kind === "file") {
      const content = state.frozenSkills?.[agent.id + ":" + skill.id];
      if (content === undefined) throw Error("Frozen skill content missing");
      skill.execution = { kind: "instructions", text: content };
    }
  if (step.config.memberId) {
    if (state.endedAt) throw Error("Run member was released");
    const member = state.team?.find((m) => m.id === step.config.memberId);
    if (
      !member ||
      member.template !== agent.id ||
      member.version !== agent.version
    )
      throw Error("Invalid run member");
    frozen.reactTools = scopedTools(frozen, step.type).filter((tool) =>
      member.tools.includes(tool),
    );
    frozen.skills = frozen.skills.filter((s) => member.skills.includes(s.id));
  }
  return frozen;
}
export function isAllowedCommand(agent: AgentDef, argv: string[]) {
  if (!agent.allowlist.length) return false;
  const rendered = argv.join(" ");
  return agent.allowlist.some(
    (pattern) =>
      pattern === "*" ||
      (pattern.endsWith(" *")
        ? rendered.startsWith(pattern.slice(0, -1))
        : pattern === rendered),
  );
}

export function attachMember(state: RunState, step: StepDef) {
  if (state.endedAt) throw Error("Run ended");
  const agent = resolveAgent(state, step);
  const skills = agent.skills.map((s) => s.id).sort();
  const tools = scopedTools(agent, step.type);
  const team = (state.team ??= []);
  const current = team.find(
    (m) =>
      m.template === agent.id &&
      m.version === agent.version &&
      JSON.stringify(m.skills) === JSON.stringify(skills) &&
      JSON.stringify(m.tools) === JSON.stringify(tools),
  );
  const member = current ?? {
    id: "member-" + randomUUID(),
    template: agent.id,
    version: agent.version,
    tools,
    skills,
    responsibility: step.title,
    createdAt: new Date().toISOString(),
  };
  if (!current) team.push(member);
  step.config.memberId = member.id;
  return { ...member, reused: !!current };
}
