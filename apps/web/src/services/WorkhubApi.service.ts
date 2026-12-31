import { hc, type InferRequestType, type InferResponseType } from "hono/client";
import type { AppType } from "@workhub/server/api";
import { contracts, failure, type Action } from "@workhub/contracts/api";

const client = hc<AppType>("/").api;
export type Payload<K extends Action> = InferRequestType<
  (typeof client)[K]["$post"]
>["json"];
export type Result<K extends Action> = InferResponseType<
  (typeof client)[K]["$post"],
  200
>;

function bind<I, O>(
  post: (
    args: { json: I },
    options: { init: { signal: AbortSignal } },
  ) => Promise<{ ok: boolean; json(): Promise<O> }>,
  schema: { parse: (data: unknown) => NoInfer<O> },
  timeoutMs = 60000,
) {
  return async (json: I, signal?: AbortSignal): Promise<O> => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await post(
      { json },
      {
        init: { signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
      },
    ).catch((error: Error) => {
      if (error.name === "TimeoutError" || error.name === "TypeError")
        throw Object.assign(Error(error.name), { name: error.name });
      throw error;
    });
    const value: unknown = await response.json().catch(() => {
      throw Error("INVALID_RESPONSE");
    });
    if (!response.ok)
      throw Error(failure.safeParse(value).data?.error ?? "ERROR");
    try {
      return schema.parse(value);
    } catch {
      throw Error("INVALID_RESPONSE");
    }
  };
}
export const rpc = {
  folder: bind(client.folder.$post, contracts.folder.output),
  switchAccount: bind(
    client.switchAccount.$post,
    contracts.switchAccount.output,
  ),
  cloudModels: bind(client.cloudModels.$post, contracts.cloudModels.output),
  flowRuntime: bind(client.flowRuntime.$post, contracts.flowRuntime.output),
  session: bind(client.session.$post, contracts.session.output),
  connect: bind(client.connect.$post, contracts.connect.output),
  disconnect: bind(client.disconnect.$post, contracts.disconnect.output),
  projects: bind(client.projects.$post, contracts.projects.output),
  list: bind(client.list.$post, contracts.list.output),
  metrics: bind(client.metrics.$post, contracts.metrics.output),
  states: bind(client.states.$post, contracts.states.output),
  issue: bind(client.issue.$post, contracts.issue.output),
  startStatus: bind(client.startStatus.$post, contracts.startStatus.output),
  autostart: bind(client.autostart.$post, contracts.autostart.output, 480000),
  preview: bind(client.preview.$post, contracts.preview.output),
  visualReport: bind(client.visualReport.$post, contracts.visualReport.output),
  start: bind(client.start.$post, contracts.start.output),
  approve: bind(client.approve.$post, contracts.approve.output),
  reject: bind(client.reject.$post, contracts.reject.output),
  stop: bind(client.stop.$post, contracts.stop.output),
  seen: bind(client.seen.$post, contracts.seen.output),
  accept: bind(client.accept.$post, contracts.accept.output),
  resolve: bind(client.resolve.$post, contracts.resolve.output),
  extensions: bind(client.extensions.$post, contracts.extensions.output),
  assist: bind(client.assist.$post, contracts.assist.output),
  bots: bind(client.bots.$post, contracts.bots.output),
  capabilities: bind(client.capabilities.$post, contracts.capabilities.output),
} satisfies {
  [K in Action]: (json: Payload<K>, signal?: AbortSignal) => Promise<Result<K>>;
};
