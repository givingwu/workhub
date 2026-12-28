import { z } from "zod";

export const ProjectRunDefaults = z
  .object({
    dirtyPolicy: z.enum(["refuse", "exclude"]).default("refuse"),
  })
  .strict();
export const ProjectFolderInfo = z.object({
  path: z.string(),
  name: z.string(),
  displayPath: z.string(),
  gitRoot: z.string().nullable(),
  branch: z.string().nullable(),
  hasCommit: z.boolean(),
  baseCommit: z.string().nullable(),
  dirty: z.boolean(),
  existingProject: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type ProjectFolder = z.infer<typeof ProjectFolderInfo>;
