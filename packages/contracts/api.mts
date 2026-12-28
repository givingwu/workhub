import * as z from "zod/mini";
import {
  optional as opt,
  nullish as maybe,
  array,
  object,
  strictObject as body,
} from "zod/mini";
export { runEvent } from "./browser.mts";

const text = z.string(),
  required = text.check(z.minLength(1)),
  integer = z.int(),
  positive = integer.check(z.positive()),
  flag = z.boolean();
const strings = array(text),
  dictionary = z.record(text, text);
const provider = z.enum(["GitHub", "GitLab"]);
const kind = z.enum(["codex", "claude"]);
const account = object({
  provider: z.enum(["GitHub", "GitLab", "Local"]),
  host: required,
  login: required,
  id: required,
});
const reference = { repo: required, number: positive };
const issue = object({
  ...reference,
  title: text,
  body: text,
  url: required,
  users: strings,
  closed: flag,
});
const state = {
  id: required,
  status: required,
  started: required,
  step: text,
  seen: opt(flag),
  outcome: maybe(text),
};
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
const previewFields = {
  acceptancePlan: opt(array(object(acceptanceRow))),
  scope: opt(text),
  publishDraft: opt(flag),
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
  checks: opt(array(object({ id: text, command: strings }))),
};
const run = object({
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
const entry = {
  id: required,
  role: required,
  name: text,
  instructions: text,
  enabled: flag,
  runtime: text,
  skills: strings,
  mcp: strings,
};
const editor = { bindings: dictionary, revision: required };
const saved = opt(array(object({ key: required, account })));
const coordinator = z.union([kind, z.literal("qoder")]);
const profile = {
  accounts: saved,
  flowRuntime: opt(coordinator),
  runtimes: opt(z.record(text, object({ version: text, reason: maybe(text) }))),
  detected: opt(strings),
  account,
  avatarUrl: maybe(text),
  demo: flag,
  bots: dictionary,
  names: dictionary,
  runtime: maybe(text),
  candidates: array(candidate),
  roster: array(candidate),
  editor: object({
    ...editor,
    entries: array(object({ ...entry, version: integer })),
  }),
};
// Workbenches still serving P0 may share the updated static bundle.
const readProfile = {
  ...profile,
  roster: opt(profile.roster),
  editor: opt(profile.editor),
};
const signedIn = object({ ...readProfile, owner: required });
const guest = body({ demo: flag, gitlabHosts: strings, accounts: saved });
const owned = { owner: required },
  page = positive.check(z.lt(10000));
const target = { ...owned, ...reference },
  start = { ...target, id: required };
const operation = { ...start, revision: integer.check(z.nonnegative()) };
const decision = body({ ...operation, token: required, comment: opt(text) });
const empty = body({});
export const failure = body({ error: required });
export const contracts = {
  session: { input: empty, output: z.union([signedIn, guest]) },
  connect: {
    input: body({ provider, host: opt(text) }),
    output: object({ account }),
  },
  switchAccount: {
    input: body({ owner: opt(required), key: required }),
    output: empty,
  },
  folder: { input: empty, output: object({ opened: flag }) },
  flowRuntime: {
    input: body({ ...owned, kind: coordinator }),
    output: object(profile),
  },
  disconnect: { input: empty, output: empty },
  projects: {
    input: body({ ...owned, page }),
    output: array(
      z.union([
        required,
        object({
          name: required,
          icon: opt(text),
          branch: opt(text),
          skipped: opt(integer),
        }),
      ]),
    ),
  },
  list: {
    input: body({ ...owned, repo: required, page, mine: flag }),
    output: object({ issues: array(issue), more: flag }),
  },
  states: {
    input: body(owned),
    output: array(object({ ...reference, ...state })),
  },
  issue: {
    input: body(target),
    output: object({
      issue,
      suggested: opt(strings),
      additionalBotIds: opt(strings),
      history: array(run),
    }),
  },
  preview: {
    input: body({
      ...target,
      criteria: strings,
      notes: text,
      publishDraft: opt(flag),
      lang: z.enum(["zh", "en"]),
    }),
    output: object(previewFields),
  },
  start: { input: body(start), output: run },
  approve: { input: decision, output: empty },
  reject: { input: decision, output: empty },
  stop: { input: body(operation), output: empty },
  seen: { input: body(operation), output: empty },
  accept: {
    input: body({
      ...operation,
      snapshot: required,
      criterionId: required,
      outcome: z.enum(["pass", "fail"]),
      reason: required,
    }),
    output: empty,
  },
  resolve: {
    input: body({ ...owned, url: required }),
    output: object({ repo: required, number: integer.check(z.nonnegative()) }),
  },
  bots: {
    input: z.union([
      body({ ...owned, bots: dictionary, names: dictionary }),
      body({
        ...owned,
        editor: body({ ...editor, entries: array(body(entry)) }),
      }),
    ]),
    output: object(profile),
  },
  capabilities: { input: body(owned), output: object(readProfile) },
};
export type Action = keyof typeof contracts;
export type Input<K extends Action> = z.infer<(typeof contracts)[K]["input"]>;
export type Output<K extends Action> = z.infer<(typeof contracts)[K]["output"]>;
