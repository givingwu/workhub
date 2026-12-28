import { z } from "zod";
export const WorkflowOrigin = z
  .object({
    sourceWorkflowId: z.string().min(1),
    sourceRevision: z.number().int().positive(),
    copyId: z.string().min(1),
    copiedAt: z.string(),
  })
  .strict();
export const ReuseDeclaration = z
  .object({
    teamId: z.string().min(1),
    externalTeam: z.boolean(),
    authorAssistance: z.enum(["none", "used", "unknown"]),
  })
  .strict();
export const RunAnnotations = z
  .object({
    humanMinutes: z.number().nonnegative().nullable(),
    reuse: ReuseDeclaration.nullable(),
    declaredBy: z.string().min(1),
    declaredAt: z.string(),
  })
  .strict();
export type AnnotationDef = z.infer<typeof RunAnnotations>;
