import { z } from "zod";
export const BotTool = z.enum([
  "read_file",
  "list_files",
  "search",
  "read_artifact",
  "write_file",
]);
export type BotToolName = z.infer<typeof BotTool>;

// Baseline plus four repair, retest and independent review cycles.
export const autonomousAssignments = 1 + 4 * 3;
export const policy = {
  maxAssignments: autonomousAssignments,
  timeoutMinutes: 5,
} as const;
