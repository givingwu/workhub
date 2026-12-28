import {
  catalog,
  describe,
  saveSettings,
  settings,
} from "@workhub/bots/capabilities.ts";
import { digest } from "@workhub/bots/workflow.mts";
import type { Input } from "@workhub/contracts/api.mts";
import { check } from "@workhub/providers/platform.ts";
import type { FlowService } from "@workhub/runner/flow.ts";
import type { Account } from "@workhub/runner/run.types.ts";
import type { LocalRunner } from "@workhub/runner/runner.ts";
import type { runnerClient } from "@workhub/runner/transport.ts";
import type { DemoStore } from "./demo.ts";
import { accounts, detectTools } from "./workspaces.ts";

type ProfileChange =
  | { kind: "bots"; input: Input<"bots"> }
  | { kind: "flowRuntime"; input: Input<"flowRuntime"> };
export async function loadProfile(
  engine: FlowService | DemoStore,
  adapter: Pick<LocalRunner, "inspect">,
  runner: Pick<ReturnType<typeof runnerClient>, "runtime">,
  account: Account,
  avatarUrl: string | null | undefined,
  demo: boolean,
  change?: ProfileChange,
) {
  const [info, claude, detected] = await Promise.all([
    demo
      ? runner.runtime().then((version) => ({ version, reason: null }))
      : adapter.inspect(),
    demo
      ? { version: "Claude · demo", reason: undefined }
      : adapter.inspect("claude"),
    demo ? [] : detectTools(),
  ]);
  const qoder = demo
    ? { version: "Qoder Cloud Agents · demo", reason: null }
    : (change?.kind === "flowRuntime"
          ? change.input.kind
          : settings(engine, account).flowRuntime) === "qoder"
      ? await adapter.inspect("qoder")
      : { version: "", reason: null };
  const runtimes = { codex: info, claude, qoder };
  check(digest(account) === digest(engine.get("account")), "AUTH");
  if (change?.kind === "flowRuntime") {
    check(
      !runtimes[change.input.kind].reason,
      runtimes[change.input.kind].reason,
    );
    engine.put("flowRuntime:" + digest(account), change.input.kind);
  }
  const config =
    change?.kind === "bots"
      ? saveSettings(engine, account, change.input)
      : settings(engine, account);
  return {
    account,
    avatarUrl,
    demo,
    ...config,
    runtime: runtimes[config.flowRuntime].version,
    runtimes,
    detected,
    accounts: accounts(engine),
    roster: config.editor.entries.map((b) => describe(b, runtimes)),
    candidates: catalog(config, info.version, info.reason, runtimes),
  };
}
