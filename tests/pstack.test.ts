import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { pstackIndex } from "../packages/runtime/src/tools/pstack-index.mts";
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
        pstackRole: "research",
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
      const index = JSON.stringify(await read());
      assert.ok(index.includes(playbook));
      assert.match(index, /Suggested for research/);
      assert.match(index, /Steps:/);
      const first = JSON.parse(
        readFileSync(join(root, "trace"), "utf8").split("\n")[0],
      );
      assert.equal(first.excerpts.length, 3);
      assert.equal(first.excerpts[0], "skills/how/SKILL.md");
      assert.ok(!JSON.stringify(first).includes("Steps:"));
      const search = (query: string, path?: string) =>
        client.callTool({ name: "read_pstack", arguments: { query, path } });
      assert.match(
        JSON.stringify(await search("调试")),
        /principle-fix-root-causes/,
      );
      assert.equal((await search("debug", playbook)).isError, true);
      assert.equal((await search("a".repeat(101))).isError, true);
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

test("discovery puts readable role suggestions first without losing bundle paths", () => {
  for (const [role, name] of [
    ["research", "how"],
    ["fix", "principle-boundary-discipline"],
    ["review", "blast-radius"],
  ] as const) {
    const index = pstackIndex(role);
    const top = index.split("Bundle paths")[0];
    assert.ok(
      top.includes(JSON.stringify({ path: "skills/" + name + "/SKILL.md" })),
    );
    assert.equal(top.split(" — ").length - 1, 3);
    for (const path of pstackPaths) assert.ok(index.includes(path));
  }
  assert.doesNotMatch(pstackIndex(), /Suggested for/);
  assert.match(pstackIndex("fix", "ZZZ-not-present-42"), /No matches/);
  assert.match(
    pstackIndex("review", "BLAST-RADIUS").split("\n")[2],
    /blast-radius/,
  );
  assert.ok(pstackIndex("fix", "skills").split("\n").length <= 12);
});

test("search distinguishes exact, related and absent skills", () => {
  const related = pstackIndex("fix", "frontend-acceptance");
  assert.match(related, /no exact name match/);
  assert.match(
    related.split("\n")[2],
    /principle-test-behavior-not-implementation/,
  );
  assert.match(
    pstackIndex("review", "根因").split("\n")[2],
    /principle-fix-root-causes/,
  );
  const exact = pstackIndex("review", "pstack:how");
  assert.match(exact, /Exact match first/);
  assert.match(exact.split("\n")[2], /skills\/how\/SKILL.md/);
  const fallback = pstackIndex("review", "zzzxq");
  assert.match(fallback, /No matches/);
  assert.match(fallback, /Suggested for review/);
});

test("progressive previews cover the pinned catalog and never expand the whole directory", () => {
  for (const { id } of pstackCatalog()) {
    const name = id.slice("pstack:".length);
    const sources: string[] = [];
    const result = pstackIndex("research", id, (path) => sources.push(path));
    assert.equal(sources[0], "skills/" + name + "/SKILL.md");
    assert.ok(sources.length <= 3);
    assert.equal(result.match(/\| Steps:/g)?.length, sources.length);
    assert.doesNotMatch(result, /disable-model-invocation:/);
  }
});

test("recommendations isolate the issue, stage and current failure signals", async () => {
  const { recommendSkills } =
    await import("../packages/agent/src/flowagent/recommend.mts");
  const task = JSON.stringify({
    title: "TypeScript",
    description: "支持接口",
    notes: "performance README",
  });
  const allowed = new Set(
    pstackPaths.flatMap((p) => {
      const m = p.match(/^skills\/([^/]+)\/SKILL\.md$/);
      return m ? ["pstack:" + m[1]] : [];
    }),
  );
  const result = recommendSkills(
    task,
    "analysis",
    [{ passed: false, output: "TS2344 private text" }],
    allowed,
  );
  assert.deepEqual(
    result.map((x) => x.skillId),
    [
      "pstack:how",
      "pstack:typescript-best-practices",
      "pstack:principle-boundary-discipline",
    ],
  );
  assert.deepEqual(result[1].reasons, [
    "failure: compiler diagnostics",
    "issue: TypeScript",
  ]);
  assert.ok(
    result.every(
      (x) =>
        !("steps" in x) &&
        pstackPaths.includes("skills/" + x.skillId.slice(7) + "/SKILL.md"),
    ),
  );
  assert.ok(!JSON.stringify(result).includes("private text"));
  const review = recommendSkills(
    "文档",
    "verification",
    [{ passed: true, output: "TS2344" }],
    allowed,
  );
  assert.deepEqual(
    review.map((x) => x.skillId),
    [
      "pstack:blast-radius",
      "pstack:technical-writing",
      "pstack:principle-prove-it-works",
    ],
  );
  assert.deepEqual(
    recommendSkills(
      "README",
      "implementation",
      [{ passed: false, output: "缺少证据" }],
      new Set([...allowed].filter((id) => id !== "pstack:technical-writing")),
    ).map((x) => x.skillId),
    [
      "pstack:principle-sequence-verifiable-units",
      "pstack:principle-prove-it-works",
      "pstack:principle-test-behavior-not-implementation",
    ],
  );
});
