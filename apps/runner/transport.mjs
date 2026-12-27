import { randomUUID } from "node:crypto";
import { check } from "@workhub/providers/platform.mjs";

// The runner owns Flowtory's engine, checkout and evidence store. No browser-provided argv.
export function runnerClient(id, send) {
  const call = (op, ...args) =>
    send({ version: 1, requestId: randomUUID(), runner: id, op, args });
  return {
    id,
    runtime: () => call("runtime"),
    platform(provider, host) {
      return Object.fromEntries(
        ["account", "projects", "one", "list"].map((name) => [
          name,
          (...args) => call("platform." + name, provider, host, ...args),
        ]),
      );
    },
    preview: (account, issue) => call("preview", account, issue),
    flow: Object.fromEntries(
      ["preview", "start", "detail", "action"].map((name) => [
        name,
        (...args) => call("flow." + name, ...args),
      ]),
    ),
  };
}
export function localTransport(runner, service) {
  return async (request) => {
    const {
      version,
      runner: id,
      op,
      args,
    } = JSON.parse(JSON.stringify(request));
    check(version === 1 && runner.id === id, "RUNNER");
    if (
      [
        "platform.account",
        "platform.projects",
        "platform.one",
        "platform.list",
      ].includes(op)
    ) {
      const [provider, host, ...rest] = args;
      return runner.platform(provider, host)[op.slice(9)](...rest);
    }
    if (op === "runtime" || op === "preview") return runner[op](...args);
    check(
      ["flow.preview", "flow.start", "flow.detail", "flow.action"].includes(
        op,
      ) && service,
      "RUNNER",
    );
    if (op === "flow.action" || op === "flow.detail")
      check(args[0].runner === id || !args[0].flowId, "RUNNER");
    return service[op.slice(5)](...args);
  };
}
