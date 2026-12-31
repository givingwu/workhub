import * as z from "zod/mini";
import { array, nullish as maybe, object, optional as opt } from "zod/mini";
export const text = z.string(),
  required = text.check(z.minLength(1)),
  integer = z.int(),
  positive = integer.check(z.positive()),
  flag = z.boolean();
export const strings = array(text),
  dictionary = z.record(text, text);
export const provider = z.enum(["GitHub", "GitLab"]);
export const kind = z.enum(["codex", "claude"]);
export const account = object({
  provider: z.enum(["GitHub", "GitLab", "Local"]),
  host: required,
  login: required,
  id: required,
});
export const reference = { repo: required, number: positive };
export const issue = object({
  ...reference,
  title: text,
  body: text,
  url: required,
  users: strings,
  avatars: opt(dictionary),
  labels: opt(array(object({ name: text, color: opt(text) }))),
  comments: opt(integer),
  closed: flag,
});
export const state = {
  id: required,
  status: required,
  started: required,
  step: text,
  assignedBot: opt(text),
  botPath: opt(strings),
  seen: opt(flag),
  outcome: maybe(text),
};
