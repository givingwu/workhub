import { z } from "zod";
export const BotTool = z.enum([
  "read_file",
  "list_files",
  "search",
  "read_artifact",
  "write_file",
]);
export type BotToolName = z.infer<typeof BotTool>;

export const policy = { maxAssignments: 8, timeoutMinutes: 5 } as const;
