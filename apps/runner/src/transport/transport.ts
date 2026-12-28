import type { RunAction } from "../run.types.ts";
import { randomUUID } from "node:crypto";
import { check, type Platform } from "@workhub/providers";
import type { LocalRunner } from "../execution/runner.ts";
import type { FlowService } from "../execution/flow.ts";

type Reads = Pick<Platform, "account" | "projects" | "one" | "list">;
type Operations = Pick<FlowService, "preview" | "start" | "detail"> & {
  action(
    record: { id: string; runner?: string; flowId?: string },
    action: string,
    token?: string,
    options?: RunAction,
  ): Promise<unknown>;
};
interface Envelope {
  version: number;
  runner: string;
  requestId?: string;
  op: string;
  args: unknown[];
}
type Send = (request: Envelope) => Promise<unknown>;

// Only expose named reads and lifecycle operations. No browser-provided argv.
export function runnerClient(id: string, send: Send) {
  function method<F extends (...args: never[]) => unknown>(
    op: string,
    ...prefix: unknown[]
  ) {
    return (...args: Parameters<F>) =>
      send({
        version: 1,
        requestId: randomUUID(),
        runner: id,
        op,
        args: [...prefix, ...args],
      }) as Promise<Awaited<ReturnType<F>>>;
  }
  return {
    id,
    runtime: method<LocalRunner["runtime"]>("runtime"),
    preview: method<LocalRunner["preview"]>("preview"),
    platform(provider: string, host?: string): Reads {
      return {
        account: method<Reads["account"]>("platform.account", provider, host),
        projects: method<Reads["projects"]>(
          "platform.projects",
          provider,
          host,
        ),
        one: method<Reads["one"]>("platform.one", provider, host),
        list: method<Reads["list"]>("platform.list", provider, host),
      };
    },
    flow: {
      preview: method<Operations["preview"]>("flow.preview"),
      start: method<Operations["start"]>("flow.start"),
      detail: method<Operations["detail"]>("flow.detail"),
      action: method<Operations["action"]>("flow.action"),
    },
  };
}

export function localTransport(
  runner: Pick<LocalRunner, "id" | "runtime" | "platform" | "preview">,
  service?: object,
): Send {
  return async (request) => {
    const {
      version,
      runner: id,
      op,
      args,
    }: Envelope = JSON.parse(JSON.stringify(request));
    check(version === 1 && runner.id === id && Array.isArray(args), "RUNNER");
    const invoke = (target: object, key: string, params: unknown[]) => {
      const fn = Reflect.get(target, key);
      check(typeof fn === "function", "RUNNER");
      return Reflect.apply(fn, target, params) as unknown;
    };
    switch (op) {
      case "platform.account":
      case "platform.projects":
      case "platform.one":
      case "platform.list": {
        const [provider, host, ...rest] = args;
        check(
          typeof provider === "string" &&
            (host == null || typeof host === "string"),
          "RUNNER",
        );
        return invoke(
          runner.platform(provider, host ?? undefined),
          op.slice(9),
          rest,
        );
      }
      case "runtime":
      case "preview":
        return invoke(runner, op, args);
      case "flow.action":
      case "flow.detail": {
        const run = args[0] as { runner?: string; flowId?: string } | undefined;
        check(service && run && (run.runner === id || !run.flowId), "RUNNER");
        return invoke(service, op.slice(5), args);
      }
      case "flow.preview":
      case "flow.start":
        check(service, "RUNNER");
        return invoke(service, op.slice(5), args);
      default:
        check(false, "RUNNER");
    }
  };
}
