import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { nodeCommands } from "../packages/runtime/src/tools/node-commands.mts";
import {
  pstackCatalog,
  resolveSkills,
} from "../packages/agent/src/bots/discovery.ts";
import {
  pstackDigest,
  pstackPaths,
  readPstack,
} from "../packages/contracts/src/runtime/pstack.mts";
import {
  settings,
  saveSettings,
} from "../packages/agent/src/bots/capabilities.ts";

test("pstack skills resolve on both runtimes and freeze through bot settings", () => {
  const catalog = pstackCatalog();
  assert.equal(new Set(catalog.map((s) => s.id)).size, 60);
  for (const s of catalog) {
    assert.ok(!s.reason && !("content" in s));
    for (const runtime of ["codex", "claude"]) {
      const [skill] = resolveSkills({ runtime, skills: [s.id] });
      assert.ok(
        skill.execution?.text.startsWith(
          "Workhub pstack " + pstackDigest + "\n",
        ),
      );
      assert.ok(skill.execution);
      assert.ok(skill.execution.text.length < 60000);
    }
  }
  assert.throws(
    () => resolveSkills({ runtime: "codex", skills: ["pstack:missing"] }),
    /BOT_POLICY/,
  );
  const db = new Map(),
    store = {
      get: (k: string) => db.get(k),
      put: (k: string, v: unknown) => db.set(k, v),
    },
    account = { login: "fixture" };
  const { editor } = settings(store, account);
  editor.entries[0].skills = ["pstack:poteto-mode"];
  saveSettings(store, account, { editor });
  assert.deepEqual(settings(store, account).editor.entries[0].skills, [
    "pstack:poteto-mode",
  ]);
});
test("pstack reference gateway requires the pinned bundle and serves only indexed Markdown", async (t) => {
  assert.equal(pstackPaths.filter((p) => p.includes("/playbooks/")).length, 22);
  for (const path of pstackPaths) readPstack(path);
  const root = mkdtempSync(join(tmpdir(), "workhub-pstack-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cfg = join(root, "config.json");
  for (const pstack of [undefined, "stale", pstackDigest]) {
    writeFileSync(
      cfg,
      JSON.stringify({
        root,
        enabledTools: ["read_file", "read_pstack"],
        pstack,
        commands: [],
        write: false,
        trace: join(root, "trace"),
        bindings: [],
        mcpServers: [],
      }),
    );
    const client = new Client({ name: "fixture", version: "1" });
    try {
      await client.connect(
        new StdioClientTransport({ ...nodeCommands.gateway(cfg), cwd: root }),
      );
      assert.equal(
        (await client.listTools()).tools.some((t) => t.name === "read_pstack"),
        pstack === pstackDigest,
      );
      if (pstack !== pstackDigest) continue;
      const read = (path?: string) =>
        client.callTool({ name: "read_pstack", arguments: { path } });
      const playbook = "skills/poteto-mode/playbooks/bug-fix.md";
      assert.ok(JSON.stringify(await read()).includes(playbook));
      assert.match(JSON.stringify(await read(playbook)), /Reproduce/);
      for (const path of [
        "../README.md",
        ".cursor-plugin/plugin.json",
        "__proto__",
      ])
        assert.equal((await read(path)).isError, true);
    } finally {
      await client.close();
    }
  }
});

test("FlowAgent settings are owner-specific, validate pstack ids and reject stale writes", () => {
  const db = new Map(),
    store = {
      get: (k: string) => db.get(k),
      put: (k: string, v: unknown) => db.set(k, v),
    },
    account = { login: "one" };
  const { editor } = settings(store, account);
  editor.coordinator = {
    instructions: "Check evidence",
    skills: ["pstack:principle-prove-it-works"],
  };
  const saved = saveSettings(store, account, { editor });
  assert.deepEqual(saved.editor.coordinator, editor.coordinator);
  assert.deepEqual(
    settings(store, { login: "two" }).editor.coordinator.skills,
    [],
  );
  assert.throws(() => saveSettings(store, account, { editor }), /BOT_STALE/);
  for (const skills of [
    ["codex:ui"],
    ["pstack:missing"],
    ["pstack:how", "pstack:how"],
  ]) {
    assert.throws(
      () =>
        saveSettings(store, account, {
          editor: {
            ...saved.editor,
            coordinator: { instructions: "", skills },
          },
        }),
      /BOT_POLICY/,
    );
  }
});
