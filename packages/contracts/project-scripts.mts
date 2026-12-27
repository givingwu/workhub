import { z } from "zod";

export const ProjectScripts = z.object({
  scripts: z.array(
    z.object({
      name: z.string(),
      command: z.array(z.string()),
      selected: z.boolean(),
    }),
  ),
});
export type ProjectScripts = z.infer<typeof ProjectScripts>;
export const PackageScripts = z.object({
  packageManager: z.string().optional(),
  scripts: z.record(z.string(), z.string()).default({}),
});
