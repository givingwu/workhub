import type { Result } from "../services/WorkhubApi.service";
export type { Api } from "../services/Workspace.service";
export type Session = Extract<Result<"session">, { owner: string }>;
export type Account = Session["account"];
export type Issue = Result<"issue">["issue"];
export type Run = Result<"issue">["history"][number];
export type Preview = Result<"preview">;
export type State = Result<"states">[number];
export type T = (cn: string, en: string) => string;
export const key = (i: { repo: string; number: number }) =>
  i.repo + "#" + i.number;
export const short = (x: string) => x.split("/").at(-1);
export const active = (r?: Pick<State, "status">) =>
  r?.status === "running" || r?.status === "approval";
export const attention = (r?: State) =>
  !!r && !r.seen && r.status !== "running";
export const lane = (i: Issue, r?: State) =>
  attention(r) || (i.closed && active(r))
    ? 0
    : i.closed
      ? 3
      : active(r)
        ? 1
        : 2;
