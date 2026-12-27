import { rpc, type Payload, type Result } from "./WorkhubApi.service";
import type { Input, Output, Action } from "@workhub/contracts/api.mts";
import { issueOptions, type Api } from "./Workspace.service";
import type { QueryClient } from "@tanstack/react-query";

// The generated Hono client must preserve every endpoint's wire types.
type Match<A, B> = 0 extends 1 & A
  ? false
  : [A, B] extends [B, A]
    ? true
    : false;
type Assert<T extends true> = T;
export type Requests = Assert<
  { [K in Action]: Match<Payload<K>, Input<K>> }[Action]
>;
export type Responses = Assert<
  { [K in Action]: Match<Result<K>, Output<K>> }[Action]
>;

export async function checkRpc(api: Api, queries: QueryClient) {
  const target = { repo: "sample/payments-web", number: 248 };
  // @ts-expect-error An authenticated call requires owner on the wire.
  rpc.issue(target);
  // @ts-expect-error No arbitrary endpoint names.
  api.deleteRun(target);
  // @ts-expect-error Issue numbers are integers, never strings.
  api.issue({ ...target, number: "248" });
  // @ts-expect-error Approval must include its operation digest.
  api.approve({ ...target, id: "run", revision: 1 });
  // @ts-expect-error No caller-supplied response type.
  api.projects<string>({ page: 1 });
  const preview = await api.preview({
    ...target,
    criteria: ["verified"],
    lang: "zh",
    notes: "",
  });
  // @ts-expect-error A preview has no execution events.
  void preview.events;
  const data = queries.getQueryData(
    issueOptions("owner", target.repo, target.number).queryKey,
  );
  const _title: string | undefined = data?.issue.title;
  // @ts-expect-error The cache retains the response type down to the issue number.
  const _number: string | undefined = data?.issue.number;
}
