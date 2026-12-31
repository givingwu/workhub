import { catalog, describe, saveSettings, settings } from "@workhub/agent/bots";
import { digest } from "@workhub/agent/workflow";
import type { Input } from "@workhub/contracts/api";
import { check } from "@workhub/providers";
import type { FlowService } from "@workhub/runner/flow";
import type { Account } from "@workhub/runner/types";
import type { LocalRunner } from "@workhub/runner";
import type { runnerClient } from "@workhub/runner/transport";
import type { DemoStore } from "../demo/demo.ts";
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
  const [info, claude, agy, detected] = await Promise.all([
    demo
      ? runner.runtime().then((version) => ({ version, reason: null }))
      : adapter.inspect(),
    demo
      ? { version: "Claude · demo", reason: undefined }
      : adapter.inspect("claude"),
    demo
      ? { version: "AGY · demo", reason: null }
      : adapter.inspect(
          "agy",
          undefined,
          change?.kind !== "flowRuntime" || change.input.kind !== "agy",
        ),
    demo ? [] : detectTools(),
  ]);
  const selected =
    change?.kind === "flowRuntime"
      ? change.input.kind
      : settings(engine, account).flowRuntime;
  const qoder = demo
    ? { version: "Qoder Cloud Agents · demo", reason: null }
    : selected === "qoder"
      ? await adapter.inspect("qoder")
      : { version: "", reason: null };
  const runtimes: Record<string, { version: string; reason?: string | null }> =
    { codex: info, claude, agy, qoder };
  if (selected === "claude-managed") {
    runtimes[selected] = demo
      ? { version: "Claude Managed Agents · demo", reason: null }
      : await adapter.inspect(selected);
  }
  if (selected.startsWith("llm:")) {
    check(!demo, "CLOUD_CONFIG");
    runtimes[selected] = await adapter.inspect(selected, digest(account));
  }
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
