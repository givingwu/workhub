import { z } from "zod";
import { DetourDecision } from "./detours.mts";
export const ReviewSchema = z
  .object({
    detour: DetourDecision.nullable().optional(),
    findings: z
      .array(
        z
          .object({
            id: z.string().min(1),
            criterionId: z.string().nullable(),
            severity: z.enum(["blocking", "warning", "info"]),
            summary: z.string().min(1),
            evidenceIds: z.array(z.string()),
            resolved: z.boolean(),
          })
          .strict(),
      )
      .optional(),
    outcome: z.enum(["pass", "fail", "review"]),
    criteria: z.array(
      z.object({
        id: z.string(),
        status: z.enum(["pass", "fail", "review"]),
        reason: z.string().min(1),
      }),
    ),
  })
  .strict();
export const reviewJson = {
  type: "object",
  additionalProperties: false,
  required: ["outcome", "criteria", "findings", "detour"],
  properties: {
    detour: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["retryable", "reentryStepId", "reason"],
          properties: {
            retryable: { type: "boolean" },
            reentryStepId: { type: "string" },
            reason: { type: "string" },
          },
        },
      ],
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "id",
          "criterionId",
          "severity",
          "summary",
          "evidenceIds",
          "resolved",
        ],
        properties: {
          id: { type: "string" },
          criterionId: { type: ["string", "null"] },
          severity: { type: "string", enum: ["blocking", "warning", "info"] },
          summary: { type: "string" },
          evidenceIds: { type: "array", items: { type: "string" } },
          resolved: { type: "boolean" },
        },
      },
    },
    outcome: { type: "string", enum: ["pass", "fail", "review"] },
    criteria: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "status", "reason"],
        properties: {
          id: { type: "string" },
          status: { type: "string", enum: ["pass", "fail", "review"] },
          reason: { type: "string" },
        },
      },
    },
  },
};
export type ReviewDef = z.infer<typeof ReviewSchema>;

/** Constrain model references to actual IDs; artifact IDs and evidence IDs are different namespaces. */
export function reviewSchemaFor(criterionIds: string[], evidenceIds: string[]) {
  return {
    ...reviewJson,
    properties: {
      ...reviewJson.properties,
      criteria: {
        ...reviewJson.properties.criteria,
        items: {
          ...reviewJson.properties.criteria.items,
          properties: {
            ...reviewJson.properties.criteria.items.properties,
            id: { type: "string", enum: criterionIds },
          },
        },
      },
      findings: {
        ...reviewJson.properties.findings,
        items: {
          ...reviewJson.properties.findings.items,
          properties: {
            ...reviewJson.properties.findings.items.properties,
            criterionId: {
              anyOf: [{ type: "null" }, { type: "string", enum: criterionIds }],
            },
            evidenceIds: evidenceIds.length
              ? { type: "array", items: { type: "string", enum: evidenceIds } }
              : { type: "array", items: { type: "string" }, maxItems: 0 },
          },
        },
      },
    },
  };
}
