import { BotTool, type BotToolName } from "@workhub/contracts/tools.mts";
import type {
  AgentDef,
  StepDef,
  WorkflowDef,
} from "@workhub/contracts/contracts.mts";

type ToolPolicy = Pick<AgentDef, "id" | "reactTools" | "role" | "writes">;

export function usesReactTools(workflow: WorkflowDef, step: StepDef) {
  return (
    workflow.executionMode === "react" ||
    (workflow.executionMode === "recorded" &&
      step.config.recordedReact === true)
  );
}

const presets = new Map<string, BotToolName[]>([
  ["locator", ["read_file", "list_files", "search"]],
  ["planner", ["read_artifact"]],
  ["implementer", [...BotTool.options]],
  ["verifier", ["read_file", "search", "read_artifact"]],
  ["summarizer", ["read_artifact"]],
]);

export function botTools(bot: ToolPolicy): BotToolName[] {
  const selected = bot.reactTools ?? presets.get(bot.id) ?? BotTool.options;
  return selected.filter(
    (tool) => tool !== "write_file" || bot.writes === "worktree",
  );
}

export function scopedTools(bot: ToolPolicy, type: StepDef["type"]) {
  return botTools(bot).filter((tool) =>
    type === "artifact.summary"
      ? tool === "read_artifact"
      : tool !== "write_file" || type === "ai.implementation",
  );
}

export function botRole(bot: ToolPolicy): StepDef["type"] {
  if (bot.role === "research") return "ai.analysis";
  if (bot.role === "review") return "ai.verification";
  if (bot.id === "summarizer") return "artifact.summary";
  if (bot.writes === "worktree" && botTools(bot).includes("write_file"))
    return "ai.implementation";
  return "ai.analysis";
}

export function validateRoster(agents: AgentDef[]) {
  if (!agents.some((bot) => bot.role === "review"))
    throw Error("ReAct needs an active verifier Bot");
  for (const bot of agents) {
    if (
      !bot.role ||
      (bot.role !== "fix" && bot.writes !== "none") ||
      !bot.id ||
      bot.id === "main-agent" ||
      bot.archived
    )
      throw Error("Invalid ReAct Bot: " + bot.id);
    if (bot.id === "summarizer") validateSummaryBot(bot);
  }
}

export function validateSummaryBot(bot?: AgentDef) {
  if (
    !bot ||
    bot.mcpBindings.length ||
    bot.skills.some(
      (s) =>
        s.enabled !== false &&
        s.execution &&
        ["command", "mcp"].includes(s.execution.kind),
    )
  )
    throw Error(
      "ReAct summary Bots can use only instructions and local evidence",
    );
}
