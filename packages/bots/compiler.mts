import { Workflow } from "@workhub/contracts/contracts.mts";
import { digest } from "@workhub/contracts/digest.mts";
import { validateRoster } from "./bot-tools.mts";
export function compileWorkflow(input: unknown) {
  const workflow = Workflow.parse(input);
  if (workflow.executionMode !== "react" || workflow.steps.length)
    throw Error("Only autonomous runs can start");
  if (new Set(workflow.agents.map((a) => a.id)).size !== workflow.agents.length)
    throw Error("Duplicate Bot");
  validateRoster(workflow.agents);
  return { workflow, hash: digest(workflow) };
}
