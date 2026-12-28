import { fileURLToPath } from "node:url";
import {
  configuration as readPlan,
  draft as buildDraft,
} from "@workhub/agent/workflow";
const executable = fileURLToPath(
  new URL("./browser-check.ts", import.meta.url),
);
export function configuration(
  root: string,
  issue: Parameters<typeof readPlan>[1],
) {
  return readPlan(root, issue, executable);
}
export function draft(input: Parameters<typeof buildDraft>[0], root: string) {
  return buildDraft(input, root, executable);
}
