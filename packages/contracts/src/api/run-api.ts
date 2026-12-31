import * as z from "zod/mini";
import { array, nullish as maybe, object, optional as opt } from "zod/mini";
import {
  dictionary,
  flag,
  integer,
  issue,
  required,
  state,
  strings,
  text,
} from "./api-fields.ts";
const runtime = object({
  kind: maybe(text),
  version: maybe(text),
  model: maybe(text),
  timeoutMinutes: maybe(integer),
});
// A historical snapshot may predate the capability catalog.
export const candidate = object({
  id: required,
  role: maybe(text),
  version: maybe(integer),
  name: maybe(text),
  instructions: maybe(text),
  runtime,
  tools: maybe(strings),
  conditionalTools: maybe(strings),
  writeScope: maybe(text),
  approval: maybe(text),
  available: maybe(flag),
  reason: maybe(text),
  skills: opt(array(object({ id: text, name: opt(text) }))),
  mcp: opt(array(object({ serverId: text, tools: strings }))),
});
const plan = object({
  mode: z.enum(["autonomous", "step-bindings"]),
  candidates: array(candidate),
  revision: opt(integer),
  workflowId: opt(text),
  steps: array(
    object({
      id: text,
      kind: text,
      botId: maybe(text),
      botVersion: maybe(integer),
      permission: maybe(text),
    }),
  ),
  budget: object({
    cycles: maybe(integer),
    repeats: maybe(integer),
    failures: maybe(integer),
  }),
});
const evidence = array(
  object({
    id: text,
    criterionId: text,
    tree: maybe(text),
    passed: flag,
    exitCode: maybe(integer),
    artifactIds: strings,
    output: opt(text),
    checkId: maybe(text),
  }),
);
const bot = { botId: maybe(text), botVersion: maybe(integer) };
const trace = object({
  team: opt(
    array(
      object({
        id: text,
        template: text,
        version: integer,
        tools: strings,
        skills: strings,
        responsibility: text,
        createdAt: text,
        released: flag,
        releaseReason: opt(text),
      }),
    ),
  ),
  decisions: array(
    object({
      id: text,
      cycle: integer,
      action: text,
      reason: text,
      at: text,
      ended: maybe(text),
      assignmentId: maybe(text),
      gate: text,
      approvalId: maybe(text),
      tree: maybe(text),
      observed: maybe(text),
      stack: opt(strings),
      references: opt(
        array(
          object({ attemptId: required, evidenceId: required, passed: flag }),
        ),
      ),
    }),
  ),
  assignments: array(
    object({
      id: text,
      decisionId: text,
      stepId: text,
      ...bot,
      task: text,
      memberId: opt(text),
      attemptIds: strings,
    }),
  ),
  attempts: array(
    object({
      id: text,
      stepId: text,
      assignmentId: maybe(text),
      number: integer,
      status: text,
      started: text,
      ended: maybe(text),
      error: text,
      summary: text,
      patch: opt(text),
      patchError: opt(z.enum(["oversize", "unreadable", "missing"])),
      patchBytes: opt(integer),
      input: opt(
        object({
          task: opt(text),
          tree: maybe(text),
          ...bot,
          checks: opt(strings),
          sources: array(
            object({
              id: text,
              kind: text,
              stepId: text,
              attemptId: text,
              number: integer,
            }),
          ),
          priorCheck: maybe(
            object({ attemptId: text, number: integer, evidence }),
          ),
        }),
      ),
      inputRefs: strings,
      evidence,
      artifacts: array(object({ id: text, kind: text })),
      logs: array(object({ at: text, type: text, detail: opt(text) })),
    }),
  ),
});
const acceptanceRow = {
  id: text,
  expected: text,
  steps: strings,
  checks: strings,
};
export const previewFields = {
  acceptancePlan: opt(array(object(acceptanceRow))),
  scope: opt(text),
  publishDraft: opt(flag),
  autoFix: opt(flag),
  publication: opt(
    object({ branch: text, files: strings, title: text, previous: opt(text) }),
  ),
  id: required,
  issue,
  criteria: strings,
  notes: text,
  base: text,
  branch: text,
  workflow: text,
  bots: dictionary,
  names: opt(dictionary),
  runtime: maybe(text),
  budget: integer,
  plan: opt(plan),
  checks: opt(
    array(object({ id: text, command: strings, requireScreenshot: opt(flag) })),
  ),
};
export const run = object({
  visualReportVersion: opt(text),
  ...previewFields,
  ...state,
  delivery: opt(
    object({
      status: z.enum([
        "checking",
        "pushing",
        "creating",
        "draft",
        "blocked",
        "unknown",
      ]),
      branch: text,
      commit: opt(text),
      url: opt(text),
      reason: opt(text),
      at: text,
    }),
  ),
  reviewNotes: opt(strings),
  report: opt(
    array(
      object({
        ...acceptanceRow,
        result: z.enum(["pass", "fail", "blocked", "untested"]),
        reason: text,
        manual: opt(
          array(
            object({ at: text, result: text, reason: text, current: flag }),
          ),
        ),
        observations: array(
          object({
            id: text,
            check: text,
            attempt: text,
            tree: text,
            before: flag,
            passed: flag,
            exit: maybe(integer),
            output: text,
            at: text,
            artifacts: strings,
            current: flag,
          }),
        ),
      }),
    ),
  ),
  trace: opt(trace),
  engineStatus: opt(text),
  source: opt(text),
  ended: maybe(text),
  revision: integer,
  error: maybe(text),
  diff: text,
  diffUnavailable: opt(flag),
  flowId: opt(text),
  freshness: maybe(text),
  snapshot: maybe(text),
  approvals: opt(
    array(
      object({
        id: text,
        stepId: text,
        status: text,
        decisionAt: maybe(text),
        comment: maybe(text),
      }),
    ),
  ),
  assessments: opt(
    array(
      object({
        criterionId: text,
        outcome: text,
        reason: text,
        evidenceIds: strings,
      }),
    ),
  ),
  pending: maybe(
    object({
      step: opt(text),
      digest: required,
      tree: maybe(text),
      patch: text,
    }),
  ),
  tree: maybe(text),
  events: array(
    object({
      ms: maybe(z.number()),
      tests: opt(array(z.nullable(text))),
      at: text,
      step: text,
      summary: text,
      tree: maybe(text),
      patch: opt(text),
      pass: opt(flag),
    }),
  ),
});
