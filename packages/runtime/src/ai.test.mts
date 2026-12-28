import { expect, it, vi } from "vitest";
import { inspectRuntime } from "./index.ts";
import { nodeCommands } from "./tools/node-commands.mts";
import { existsSync } from "node:fs";

it.each(["codex", "claude"] as const)(
  "probes %s via the injected CLI only",
  async (kind) => {
    const probe = vi
      .fn()
      .mockResolvedValueOnce("v1\n")
      .mockRejectedValueOnce(Error("logged out"));
    expect(await inspectRuntime(kind, probe)).toEqual({
      version: "v1",
      reason: kind === "codex" ? "CODEX_LOGIN" : "CLAUDE_LOGIN",
    });
    expect(probe.mock.calls).toEqual([
      [kind, ["--version"]],
      [kind, [kind === "codex" ? "login" : "auth", "status"]],
    ]);
  },
);
it("does not fall back to a local runtime for an unknown provider", () => {
  const probe = vi.fn();
  expect(() => inspectRuntime("unknown", probe)).toThrow("Unsupported runtime");
  expect(probe).not.toHaveBeenCalled();
});
it("resolves both isolated tool entry points relative to the adapter", () => {
  for (const command of [
    nodeCommands.environment(),
    nodeCommands.gateway("config"),
  ]) {
    expect(existsSync(command.args[0])).toBe(true);
  }
});
