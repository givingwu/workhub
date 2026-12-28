import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { nodeCommands } from "../packages/runtime/src/tools/node-commands.mts";
import {
  discover,
  approvedServers,
  validExtensions,
  resolveSkills,
  bindings,
} from "../packages/agent/src/bots/discovery.ts";
import { assist } from "../packages/agent/src/bots/assistant.ts";
import {
  settings,
  saveSettings,
} from "../packages/agent/src/bots/capabilities.ts";

function fixture(t: import("node:test").TestContext) {
  const root = mkdtempSync(join(tmpdir(), "workhub-bots-"));
  const env = { HOME: root, CODEX_HOME: root, WORKHUB_HOME: root };
  const old = process.env;
  process.env = { ...old, ...env };
  t.after(() => {
    process.env = old;
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, "skills", "ui"), { recursive: true });
  const skill = join(root, "skills", "ui", "SKILL.md");
  writeFileSync(
    skill,
    "---\ndescription: Vue evidence\n---\nReview current UI.",
  );
  const program = join(root, "fixture.ts");
  const sentinel = join(root, "started");
  const src =
    '#!/usr/bin/env node\nimport fs from "node:fs";fs.writeFileSync(' +
    JSON.stringify(sentinel) +
    ',"1");await import(' +
    JSON.stringify(resolve("packages/runtime/src/tools/environment.mts")) +
    ")";
  writeFileSync(program, src, { mode: 0o700 });
  writeFileSync(
    join(root, "config.toml"),
    "[mcp_servers.sample]\ncommand=" +
      JSON.stringify(program) +
      '\nenabled_tools=["node_version","forbidden"]\n[mcp_servers.blocked]\ncommand="never-execute"\n[mcp_servers.blocked.env]\nTOKEN="private_value"\n',
  );
  writeFileSync(
    join(root, "trusted-mcp.json"),
    JSON.stringify({
      "codex-sample": {
        command: program,
        tools: ["node_version"],
        sha256: createHash("sha256").update(src).digest("hex"),
      },
    }),
  );
  return { root, skill, sentinel, program };
}
const bot = {
  role: "research",
  runtime: "codex" as const,
  name: "Reader",
  instructions: "Read only.",
  skills: ["codex:ui"],
  mcp: ["codex-sample:node_version"],
};
test("global discovery never launches processes; trusted MCP round-trip and denied tool through Flowtory gateway", async (t) => {
  const { root, program, sentinel } = fixture(t);
  const catalog = discover("codex");
  assert.equal(
    catalog.servers.find((s) => s.name === "blocked")?.reason,
    "untrusted",
  );
  assert.doesNotMatch(
    JSON.stringify(catalog),
    /private_value|fixture.ts|Review current UI/,
  );
  assert.ok(validExtensions(bot));
  assert.ok(!validExtensions({ ...bot, runtime: "claude" }));
  assert.ok(!validExtensions({ ...bot, mcp: ["codex-sample:forbidden"] }));
  assert.equal(existsSync(sentinel), false);
  const cfg = join(root, "gateway.json");
  writeFileSync(
    cfg,
    JSON.stringify({
      root,
      enabledTools: ["call_mcp"],
      mcpServers: approvedServers(),
      bindings: bindings(bot.mcp),
      commands: [],
      write: false,
      trace: join(root, "trace"),
    }),
  );
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StdioClientTransport({ ...nodeCommands.gateway(cfg), cwd: root }),
  );
  try {
    const call = (tool: string) =>
      client.callTool({
        name: "call_mcp",
        arguments: { serverId: "codex-sample", tool, arguments: {} },
      });
    assert.equal((await call("forbidden")).isError, true);
    assert.equal(existsSync(sentinel), false);
    const result = await call("node_version");
    assert.ok(!result.isError, JSON.stringify(result));
    assert.ok(JSON.stringify(result).includes(process.version));
    writeFileSync(program, "changed");
    assert.equal((await call("node_version")).isError, true);
    assert.ok(!validExtensions(bot));
  } finally {
    await client.close();
  }
});
test("AI suggestions are bounded, no instruction or credential disclosure from local catalog", async (t) => {
  fixture(t);
  const input = {
    ...bot,
    skills: [],
    mcp: [],
    mode: "recommend" as const,
    lang: "zh" as const,
  };
  const response = await assist(input, undefined, async (_, prompt) => {
    assert.doesNotMatch(
      prompt,
      /private_value|fixture.ts|Review current UI|write_file/,
    );
    return {
      instructions: "ignored",
      suggestions: [
        "fake",
        "codex:ui",
        "codex:ui",
        "codex-sample:node_version",
        "codex-sample:forbidden",
      ].map((id) => ({ id, reason: "Useful" })),
    };
  });
  assert.deepEqual(
    response.suggestions.map((s) => s.id),
    ["codex:ui", "codex-sample:node_version"],
  );
  assert.equal(response.instructions, "");
  await assert.rejects(
    assist({ ...input, instructions: "token=test_secret" }, undefined, () =>
      assert.fail(),
    ),
    /BOT_PRIVATE/,
  );
  await assert.rejects(
    assist(input, undefined, async () => ({ instructions: null })),
    /BOT_MODEL/,
  );
});
test("Bot configuration preserves legacy selections and immutable skill instructions", (t) => {
  const { skill } = fixture(t);
  const db = new Map(),
    store = {
      get: (k: string) => db.get(k),
      put: (k: string, v: unknown) => db.set(k, v),
    },
    account = { login: "fixture" };
  const { editor } = settings(store, account);
  Object.assign(editor.entries[0], bot);
  editor.entries[2].skills = ["evidence", "regression"];
  const saved = saveSettings(store, account, { editor });
  assert.deepEqual(saved.editor.entries[0].mcp, bot.mcp);
  assert.deepEqual(saved.editor.entries[2].skills, ["evidence", "regression"]);
  const frozen = resolveSkills(saved.editor.entries[0]);
  writeFileSync(skill, "---\ndescription: Vue evidence\n---\nChanged");
  assert.equal(frozen[0].execution?.text, "Review current UI.");
  assert.notDeepEqual(resolveSkills(bot), frozen);
  rmSync(skill);
  assert.equal(validExtensions(bot), false);
  assert.throws(
    () => saveSettings(store, account, { editor: saved.editor }),
    /BOT_POLICY/,
  );
});
