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
