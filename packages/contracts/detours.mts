import { z } from "zod";
export const DetourPolicy = z
  .object({
    trigger: z.literal("retryable-verification"),
    fromStepId: z.string().min(1),
    toStepId: z.string().min(1),
    maxDetours: z.number().int().min(1).max(2),
  })
  .strict();

/** A verifier's explicit decision; free-form wording is never a retry trigger. */
export const DetourDecision = z
  .object({
    retryable: z.boolean(),
    reentryStepId: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

export const DetourRecord = z
  .object({
    number: z.number().int().min(1).max(2),
    cap: z.number().int().min(1).max(2),
    reentryStepId: z.string().min(1),
    reason: z.string().min(1),
    durationMs: z.number().nonnegative(),
  })
  .strict()
  .refine((record) => record.number <= record.cap);

export type DetourExecution = z.infer<typeof DetourRecord> & {
  triggerStepId: string;
  triggerAttemptId: string;
  startedAt: string;
  endedAt: string | null;
  endedAtGate?: string;
  returned?: boolean;
  pendingGateIds?: string[];
  artifactIds: string[];
};
