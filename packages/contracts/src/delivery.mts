import { z } from "zod";
export const Environment = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    name: z.string().min(1),
    revision: z.number().int().positive(),
    kind: z.enum(["local", "remote"]),
    target: z.string().min(1),
    enabled: z.boolean().default(true),
    allowedOperations: z
      .array(
        z.enum([
          "remote.job",
          "deployment.apply",
          "release.apply",
          "observation.check",
        ]),
      )
      .min(1),
    envNames: z.array(z.string().regex(/^[A-Z_][A-Z0-9_]*$/)).default([]),
  })
  .strict();
export const OperationStatus = z.enum([
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "unknown",
]);
export const Operation = z
  .object({
    id: z.string(),
    runId: z.string(),
    stepId: z.string(),
    attemptId: z.string(),
    type: z.enum([
      "remote.job",
      "deployment.apply",
      "release.apply",
      "observation.check",
    ]),
    status: OperationStatus,
    environment: Environment,
    baseCommit: z.string(),
    snapshotId: z.string(),
    operationDigest: z.string(),
    approvalId: z.string(),
    argv: z.array(z.string()).min(1),
    pollArgv: z.array(z.string()).optional(),
    startedAt: z.string(),
    endedAt: z.string().nullable(),
    externalRef: z.string().nullable(),
    externalUrl: z.string().nullable(),
    artifactIds: z.array(z.string()),
    deploymentId: z.string().nullable(),
    releasePercent: z.number().min(0).max(100).nullable(),
    action: z.enum(["apply", "rollback", "observe"]),
    samples: z.array(
      z.object({
        at: z.string(),
        exitCode: z.number().nullable(),
        passed: z.boolean(),
        artifactId: z.string(),
        value: z.number().nullable(),
      }),
    ),
    error: z.string().optional(),
    reconciledAt: z.string().optional(),
  })
  .strict();
export type EnvironmentDef = z.infer<typeof Environment>;
export type OperationDef = z.infer<typeof Operation>;
export const RemoteResult = z
  .object({
    id: z.string().min(1),
    status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
    url: z
      .string()
      .url()
      .refine((value) => {
        const url = new URL(value);
        return (
          ["http:", "https:"].includes(url.protocol) &&
          !url.username &&
          !url.password
        );
      })
      .optional(),
  })
  .strict();
