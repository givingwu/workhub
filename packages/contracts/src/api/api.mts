import * as z from "zod/mini";
import {
  array,
  strictObject as body,
  nullish as maybe,
  object,
  optional as opt,
} from "zod/mini";
export { runEvent } from "./browser.mts";
export { candidate } from "./run-api.ts";

import {
  account,
  dictionary,
  flag,
  integer,
  issue,
  kind,
  positive,
  provider,
  reference,
  required,
  state,
  strings,
  text,
} from "./api-fields.ts";
import { candidate, previewFields, run } from "./run-api.ts";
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
const editor = {
  coordinator: opt(body({ instructions: text, skills: strings })),
  bindings: dictionary,
  revision: required,
};
const saved = opt(array(object({ key: required, account })));
import {
  coordinator,
  modelConfig,
  modelSummary,
  modelId,
} from "../runtime/cloud.ts";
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
  cloudModels: {
    input: body({ ...owned, add: opt(modelConfig), remove: opt(modelId) }),
    output: object({ models: array(modelSummary), selected: coordinator }),
  },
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
  extensions: {
    input: body({ ...owned, runtime: kind }),
    output: object({
      skills: array(
        object({
          id: text,
          name: text,
          description: text,
          source: text,
          reason: text,
        }),
      ),
      servers: array(
        object({
          id: text,
          name: text,
          description: text,
          source: text,
          reason: text,
          tools: strings,
        }),
      ),
    }),
  },
  assist: {
    input: body({
      ...owned,
      mode: z.enum(["generate", "improve", "recommend"]),
      lang: z.enum(["zh", "en"]),
      runtime: kind,
      role: entry.role,
      name: text,
      instructions: text,
      skills: strings,
      mcp: strings,
    }),
    output: object({
      instructions: text,
      suggestions: array(
        object({ field: z.enum(["skills", "mcp"]), id: text, reason: text }),
      ),
    }),
  },
  metrics: {
    input: body(owned),
    output: object({
      required: integer,
      traced: integer,
      repeats: integer,
      samples: integer,
    }),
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
      localBrowser: opt(flag),
      additionalBotIds: opt(strings),
      history: array(run),
    }),
  },
  startStatus: {
    input: body({ ...target, requestId: z.uuid() }),
    output: object({ planning: flag, run: opt(run) }),
  },
  autostart: {
    input: body({
      requestId: z.uuid(),
      ...target,
      notes: text,
      lang: z.enum(["zh", "en"]),
      authorizeDraft: z.literal(true),
    }),
    output: run,
  },
  preview: {
    input: body({
      ...target,
      criteria: strings,
      notes: text,
      publishDraft: opt(flag),
      autoFix: opt(flag),
      lang: z.enum(["zh", "en"]),
    }),
    output: object(previewFields),
  },
  visualReport: {
    input: body(start),
    output: object({ html: required, archiveVersion: opt(text) }),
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
