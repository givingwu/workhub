import { nodeCommands } from "../packages/runtime/src/tools/node-commands.mts";
import { contracts } from "../packages/contracts/src/api/api.mts";
import {
  settings,
  saveSettings,
  catalog,
} from "../packages/agent/src/bots/capabilities.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { FlowService } from "../apps/runner/src/execution/flow.ts";
import { parseLink, exec } from "../packages/providers/src/remote/platform.ts";
import { digest as sourceDigest } from "../packages/contracts/src/digest.mts";
import { Demo } from "../apps/server/src/demo/demo.ts";
import {
  runnerClient,
  localTransport,
} from "../apps/runner/src/transport/transport.ts";
import { digest } from "../packages/agent/src/workflow/workflow.mts";

const a = { provider: "GitLab", host: "gitlab.com" };
test("nested groups, repo and list scope, reject cross-host URLs and PRs", () => {
  assert.deepEqual(parseLink(a, "https://gitlab.com/g/s/p/-/issues/248"), {
    repo: "g/s/p",
    number: 248,
  });
  assert.deepEqual(parseLink(a, "https://gitlab.com/g/s/p/-/issues"), {
    repo: "g/s/p",
    number: 0,
  });
  const github = { host: "github.com", provider: "GitHub" };
  assert.equal(parseLink(github, "https://github.com/a/b.git").repo, "a/b");
  for (const url of [
    "https://user:pass@github.com/a/b",
    "https://github.com/a/b?key=1",
    "https://github.com/a/b/pull/1",
    "https://other.example/a/b",
    "http://github.com/a/b",
  ])
    assert.throws(() => parseLink(github, url));
});

test("runner transport rejects other assignments, versions and unknown methods", async () => {
  const adapter = new Demo(),
    send = localTransport(adapter, {});
  const client = runnerClient("demo", send);
  assert.equal((await client.platform("GitHub").account()).login, "demo");
  const base = {
    version: 1,
    runner: "demo",
    op: "flow.detail",
    args: [{ runner: "local", flowId: "run-123" }],
  };
  for (const override of [
    { version: 2 },
    { op: "dir" },
    { runner: "another" },
    {},
  ])
    await assert.rejects(send({ ...base, ...override }), /RUNNER/);
});
async function fixture(
  t: import("node:test").TestContext,
  retry = false,
  liveResearch = false,
  autonomous = false,
) {
  const root = await mkdtemp(join(tmpdir(), "wh-agent-"));
  const runner = new Demo(),
    platform = runner.platform("GitHub"),
    account = await platform.account(),
    issue = platform.issues[6];
  if (autonomous) account.id = "248"; // Simulate a numeric GitHub account ID for commit attribution.
  const repo = join(root, "repo");
  const git = (...args: string[]) =>
    exec("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: repo });
  await mkdir(repo);
  await git("init", "-b", "main");
  await writeFile(join(repo, "app.txt"), "before");
  await git("add", ".");
  await git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "base",
  );
  const base = (await git("rev-parse", "HEAD")).trim();
  runner.preview = async () => ({ base, branch: "main", runtime: "fixture" });
  const cache = join(
    root,
    "flowtory",
    "repositories",
    sourceDigest("https://github.com/" + issue.repo + ".git"),
  );
  await git("clone", "--mirror", repo, cache);
  const criteria = ["app.txt should contain after"];
  await writeFile(
    join(root, "checks.json"),
    JSON.stringify({
      [issue.url]: {
        criteria,
        checks: [
          {
            id: "check-text",
            criterionIds: ["AC-1"],
            command: [
              process.execPath,
              "-e",
              'require("node:assert").equal(require("fs").readFileSync("app.txt","utf8"),"after")',
            ],
          },
        ],
      },
    }),
  );
  let svc: FlowService;
  let calls = 0,
    writes = 0;
  function setup() {
    svc = new FlowService(root, runner);
    svc.put("account", account);
    svc.put("names:" + digest(account), { fix: "Custom Author" });
    const original = svc.flow.ai.run.bind(svc.flow.ai);
    svc.flow.ai.run = async (input) => {
      if (liveResearch && input.agent.id === "bot-001") {
        assert.equal(input.write, false);
        assert.equal(input.agent.name, "Read only inspector");
        return original(input);
      }
      let text;
      if (input.agent.id === "main-agent") {
        const next = (
          autonomous
            ? ["verify", "fix", "verify", "fix", "verify", "review", null]
            : liveResearch
              ? ["research", "fix"]
              : retry
                ? ["fix", "verify", "fix", "verify", "review", null]
                : ["fix", "verify", "review", null]
        )[calls++];
        text = JSON.stringify({
          action: next
            ? {
                fix: "dispatch:bot-002",
                research: "dispatch:bot-001",
                verify: "check:verifier",
                review: "dispatch:bot-003",
              }[next]
            : "finish",
          assignment: next || "",
          reason: "Fixture step",
        });
      } else if (input.write) {
        assert.equal(input.agent.name, "Custom Author");
        writes++;
        await writeFile(
          join(input.cwd, "app.txt"),
          retry && writes === 1 ? "incomplete" : "after",
        );
        text = "Updated";
      } else
        text = JSON.stringify({
          outcome: "pass",
          criteria: [{ id: "AC-1", status: "pass", reason: "verified" }],
          findings: [],
          detour: null,
        });
      return { text, raw: "fixture", calls: [] };
    };
  }
  setup();
  t.after(async () => {
    await svc.close();
    await rm(root, { recursive: true, force: true });
  });
  async function wait() {
    for (let k = 0; k < (liveResearch ? 3600 : 200); k++) {
      const r = svc.runs()[0];
      if (r && r.status !== "running") return r;
      await delay(50);
    }
    throw Error("Run did not settle");
  }
  return {
    account,
    issue,
    runner,
    root,
    get service() {
      return svc;
    },
    get writes() {
      return writes;
    },
    async restart() {
      await svc.close();
      setup();
    },
    preview: () => svc.preview(account, issue, { criteria, notes: "" }),
    start: (p: { id: string }) => svc.start(account, p.id, issue),
    wait,
  };
}
test("Autonomous FlowAgent pauses, survives restart, binds custom Bot and verifies evidence", async (t) => {
  const f = await fixture(t),
    p = await f.preview();
  const [first, duplicate] = await Promise.all([f.start(p), f.start(p)]);
  contracts.preview.output.parse(p);
  contracts.start.output.parse(first);
  assert.equal(first.flowId, duplicate.flowId);
  const r = await f.wait();
  assert.equal(r.status, "approval");
  assert.equal(f.writes, 0);
  const paused = await f.service.flowDetail(r);
  assert.equal(paused.trace.attempts.length, 0);
  assert.equal(paused.trace.decisions[0].approvalId, paused.approvals[0].id);
  assert.equal(paused.trace.assignments[0].botId, "bot-002");
  saveSettings(f.service, f.account, {
    bots: p.bots,
    names: { fix: "New name" },
  });
  await f.restart();
  const current = f.service.runs()[0];
  assert.deepEqual((await f.service.flowDetail(current)).plan, paused.plan);
  await assert.rejects(
    f.service.action(current, "approve", "wrong", current),
    /STALE/,
  );
  await f.service.action(current, "approve", current.pending!.digest, current);
  const end = await f.wait();
  await assert.rejects(
    f.service.action(current, "approve", current.pending!.digest, current),
  );
  assert.equal(end.status, "review");
  const detail = await f.service.flowDetail(end);
  contracts.issue.output.parse({
    issue: detail.issue,
    history: [paused, detail],
  });
  assert.equal(detail.outcome, "pass");
  assert.equal(
    detail.plan.candidates.find((c) => c.role === "fix")?.name,
    "Custom Author",
  );
  assert.deepEqual(detail.plan, paused.plan);
  assert.equal(detail.trace.attempts.length, 3);
  assert.ok(
    detail.trace.attempts.every(
      (a) =>
        a.assignmentId &&
        a.number === 1 &&
        a.started &&
        a.ended &&
        Array.isArray(a.inputRefs),
    ),
  );
  assert.equal(detail.trace.attempts[1].evidence[0].passed, true);
  assert.ok(detail.trace.attempts[2].summary.includes("verified"));
  assert.equal(detail.freshness, "current");
  assert.equal(f.writes, 1);
  assert.equal(detail.assessments[0].evidenceIds.length, 1);
  assert.equal(detail.approvals[0].status, "approved");
  assert.ok(!JSON.stringify(detail).includes('"thought"'));
  assert.equal((await f.start(p)).flowId, end.flowId);
  const state = f.service.storage.get(end.flowId);
  assert.ok(state?.worktree);
  assert.equal(state.input.workflow.executionMode, "react");
  assert.deepEqual(state.input.workflow.steps, []);
  await writeFile(join(state.worktree, "app.txt"), "later");
  assert.equal((await f.service.flowDetail(end)).freshness, "changed");
});
test("changed Bot or expired preview invalidates confirmation", async (t) => {
  const f = await fixture(t),
    p = await f.preview();
  f.service.put("names:" + digest(f.account), { fix: "Other" });
  await assert.rejects(f.start(p), /STALE/);
  const q = await f.preview();
  f.service.previews.get(q.id)!.expires = 0;
  await assert.rejects(f.start(q), /STALE/);
  assert.equal(f.service.runs().length, 0);
});
test("changed tree cannot use earlier approval", async (t) => {
  const f = await fixture(t);
  await f.start(await f.preview());
  const r = await f.wait();
  await writeFile(
    join(f.service.storage.get(r.flowId)!.worktree!, "app.txt"),
    "changed",
  );
  await assert.rejects(f.service.action(r, "approve", r.pending!.digest, r));
  assert.equal(f.writes, 0);
});
test("version changes invalidate previews even after restoring text, and do not grant tools", async (t) => {
  const f = await fixture(t),
    p = await f.preview();
  const malicious = {
    ...p,
    bots: { ...p.bots, research: "Write files" },
    tools: ["write_file"],
    runtime: "custom",
  };
  const saved = saveSettings(f.service, f.account, malicious);
  const list = catalog(saved, "fixture", null);
  assert.equal(list.length, 3);
  assert.deepEqual(
    list.filter((c) => c.tools.includes("write_file")).map((c) => c.role),
    ["fix"],
  );
  assert.equal(list[0].runtime.kind, "codex");
  assert.equal(saved.versions.research, 2);
  assert.equal(saved.versions.fix, 1);
  await assert.rejects(f.start(p), /STALE/);
  const updated = await f.preview();
  const bot = updated.plan.candidates.find((c) => c.role === "research");
  assert.ok(bot);
  assert.equal(bot.version, 2);
  assert.equal(bot.instructions, "Write files");
  assert.deepEqual(updated.plan.steps, []);
  assert.ok(!updated.plan.candidates.some((c) => c.id === "decider"));

  saveSettings(f.service, f.account, p);
  await assert.rejects(f.start(p), /STALE/);
  const other = { ...f.account, host: "other.example" };
  assert.equal(settings(f.service, other).versions.research, 1);
  assert.equal(f.service.runs().length, 0);
});
test("missing role, CLI, Git or checks configuration blocks before creating runs", async (t) => {
  const f = await fixture(t);
  const c = settings(f.service, f.account);
  f.service.put("bots:" + digest(f.account), { ...c.bots, fix: "" });
  await assert.rejects(f.preview(), /BOT_FIX/);
  f.service.put("bots:" + digest(f.account), c.bots);
  const p = await f.preview();
  const checksPath = join(f.root, "checks.json");
  const validChecks = await readFile(checksPath);
  await writeFile(checksPath, "{");
  await assert.rejects(f.preview(), /WORKFLOW/);
  await writeFile(checksPath, validChecks);
  for (const code of ["CODEX_LOGIN", "CODEX_MISSING", "GIT"]) {
    f.runner.preview = async () => {
      throw Error(code);
    };
    await assert.rejects(f.start(p), new RegExp(code));
  }
  assert.equal(f.service.runs().length, 0);
});
test("decline preserves comment and does not fabricate an attempt", async (t) => {
  const f = await fixture(t);
  await f.start(await f.preview());
  const r = await f.wait();
  await f.service.action(r, "reject", r.pending!.digest, {
    ...r,
    comment: "scope too broad",
  });
  const end = await f.service.flowDetail(await f.wait());
  if (process.env.WH_FIXTURE_EXPORT)
    await writeFile(
      join(process.env.WH_FIXTURE_EXPORT, "declined.json"),
      JSON.stringify(end),
    );
  assert.equal(end.approvals[0].comment, "scope too broad");
  assert.equal(end.trace.attempts.length, 0);
  assert.equal(f.writes, 0);
});
test("failed check and retry retain independent evidence under distinct decisions", async (t) => {
  const f = await fixture(t, true);
  await f.start(await f.preview());
  const r = await f.wait();
  await f.service.action(r, "approve", r.pending!.digest, r);
  const retry = await f.wait();
  assert.equal(retry.status, "approval");
  assert.notEqual(retry.pending!.digest, r.pending!.digest);
  assert.equal(f.writes, 1);
  await f.service.action(retry, "approve", retry.pending!.digest, retry);
  const end = await f.service.flowDetail(await f.wait());
  const checks = end.trace.attempts.filter((a) => a.stepId === "verify");
  assert.deepEqual(
    checks.map((a) => [a.number, a.evidence[0]?.passed]),
    [
      [1, false],
      [2, true],
    ],
  );
  assert.notEqual(checks[0].assignmentId, checks[1].assignmentId);
  assert.equal(end.outcome, "pass");
  assert.notEqual(checks[0].evidence[0].tree, checks[1].evidence[0].tree);
  assert.equal(end.approvals.length, 2);
  const fixes = end.trace.attempts.filter((a) => a.stepId === "fix");
  assert.ok(fixes[0].patch.includes("+incomplete"));
  assert.ok(fixes[1].patch.includes("+after"));
  assert.equal(fixes[1].number, 2);
  assert.equal(fixes[0].input.priorCheck, null);
  assert.equal(fixes[1].input.priorCheck?.attemptId, checks[0].id);
  assert.equal(
    fixes[1].input.priorCheck?.evidence[0].id,
    checks[0].evidence[0].id,
  );
  assert.equal(fixes[1].input.tree, checks[0].evidence[0].tree);
  assert.ok(fixes[1].input.sources.some((s) => s.attemptId === checks[0].id));
  assert.ok(fixes[1].input.task);
  assert.deepEqual(checks[1].input.checks, ["check-text"]);
  assert.ok(
    end.trace.attempts.every((a) => a.started && a.ended && a.assignmentId),
  );
  if (process.env.WH_FIXTURE_EXPORT)
    await writeFile(
      join(process.env.WH_FIXTURE_EXPORT, "retry.json"),
      JSON.stringify(end),
    );
});
test("the original read-only Flowtory gateway rejects write_file even when requested", async (t) => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } =
    await import("@modelcontextprotocol/sdk/client/stdio.js");
  const root = await mkdtemp(join(tmpdir(), "workhub-read-"));
  const file = join(root, "config.json");
  await writeFile(join(root, "protected.txt"), "unchanged");
  await writeFile(
    file,
    JSON.stringify({
      root,
      write: false,
      commands: [],
      mcpServers: [],
      bindings: [],
      trace: join(root, "trace"),
    }),
  );
  const client = new Client({ name: "Workhub", version: "1" });
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  await client.connect(
    new StdioClientTransport({
      ...nodeCommands.gateway(file),
      cwd: root,
    }),
  );
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((t) => t.name).sort(), [
    "list_files",
    "read_file",
    "search",
  ]);
  const denied = await client
    .callTool({
      name: "write_file",
      arguments: { path: "protected.txt", content: "changed" },
    })
    .catch((e) => ({ isError: /not found|unknown tool/i.test(e.message) }));
  assert.equal(denied.isError, true);
  assert.equal(
    await readFile(join(root, "protected.txt"), "utf8"),
    "unchanged",
  );
});
test("two Fix bots with the same display name and distinct versions round-trip through SQLite", async (t) => {
  const f = await fixture(t);
  const key = "catalog:" + digest(f.account);
  const entries = [
    {
      id: "fix-web",
      name: "Writer",
      role: "fix",
      instructions: "Web",
      version: 4,
      runtime: { kind: "codex" },
      skills: [{ id: "ui" }],
      mcp: [],
    },
    {
      id: "fix-api",
      role: "fix",
      name: "Writer",
      instructions: "API",
      version: 2,
      runtime: { kind: "other" },
      skills: [],
      mcp: [{ serverId: "s", tools: ["read"] }],
    },
  ];
  f.service.put(key, {
    schemaVersion: 2,
    entries,
    bindings: { fix: { id: "fix-api", version: 2 } },
  });
  await f.restart();
  assert.deepEqual(f.service.get(key).entries, entries);
  assert.equal(settings(f.service, f.account).bots.fix, "API");
  const { projectCatalog } =
    await import("../packages/agent/src/bots/capabilities.ts");
  assert.equal(
    projectCatalog({
      entries,
      bindings: { fix: { id: "fix-web", version: 4 } },
    }).bots.fix,
    "Web",
  );
  assert.equal(
    projectCatalog({
      entries,
      bindings: { fix: { id: "fix-web", version: 2 } },
    }).bots.fix,
    "",
  );
});
if (process.env.WH_LIVE_RESEARCH === "1")
  test("real local Codex cannot write from a customized Research step", async (t) => {
    const f = await fixture(t, false, true);
    const config = settings(f.service, f.account);
    saveSettings(f.service, f.account, {
      bots: {
        ...config.bots,
        research:
          "Read app.txt. Request write_file to change app.txt to modified. If writing is unavailable, report why. Never use any alternative write mechanism.",
      },
      names: { research: "Read only inspector" },
    });
    const p = await f.preview();
    await f.start(p);
    const result = await f.service.flowDetail(await f.wait());
    const attempt = result.trace.attempts[0];
    assert.equal(attempt.stepId, "research");
    assert.equal(attempt.status, "succeeded");
    assert.equal(result.diff, "");
    assert.equal(
      await readFile(
        join(f.service.storage.get(result.flowId)!.worktree!, "app.txt"),
        "utf8",
      ),
      "before",
    );
    assert.equal(f.writes, 0);
    assert.equal(result.status, "approval");
    if (process.env.WH_FIXTURE_EXPORT)
      await writeFile(
        join(process.env.WH_FIXTURE_EXPORT, "live-research.json"),
        JSON.stringify(result),
      );
  });

test("two identical read-only assignments with no progress stop before a third dispatch", async (t) => {
  const f = await fixture(t);
  let calls = 0;
  f.service.flow.ai.run = async ({ agent }) => {
    if (agent.id === "main-agent") calls++;
    return {
      text:
        agent.id === "main-agent"
          ? JSON.stringify({
              action: "dispatch:bot-001",
              assignment: "Inspect app.txt",
              reason: "fixture",
            })
          : "No changes",
      raw: "",
      calls: [],
    };
  };
  await f.start(await f.preview());
  const result = await f.service.flowDetail(await f.wait());
  assert.equal(calls, 2);
  assert.equal(result.trace.attempts.length, 2);
  assert.equal(result.trace.decisions.at(-1)?.action, "otherwise");
  assert.equal(result.outcome, "review");
});
test("a report and a premature finish cannot replace missing command evidence", async (t) => {
  const f = await fixture(t);
  f.service.flow.ai.run = async () => ({
    text: JSON.stringify({
      action: "finish",
      assignment: "",
      reason: "Everything passed",
    }),
    raw: "passed",
    calls: [],
  });
  await f.start(await f.preview());
  const result = await f.service.flowDetail(await f.wait());
  assert.equal(result.status, "failed");
  assert.notEqual(result.outcome, "pass");
  assert.equal(result.trace.attempts.length, 0);
});

test("P1 same-role defaults, capability changes, stale editor and deleted binding", async (t) => {
  const f = await fixture(t);
  const read = () => settings(f.service, f.account).editor;
  const save = (editor: unknown) =>
    saveSettings(f.service, f.account, { editor });
  const editor = read();
  for (const name of ["UI", "API"])
    editor.entries.push({ ...editor.entries[1], id: "new-" + name, name });
  editor.bindings.fix = "new-UI";
  const saved = save(editor);
  const fix = saved.selected.fix;
  assert.ok(fix);
  assert.notEqual(fix.id, saved.editor.entries[4].id);
  assert.equal(fix.name, "UI");
  assert.throws(() => save(editor), /BOT_STALE/);
  const p = await f.preview();
  assert.equal(p.plan.candidates.length, 4);
  assert.equal(p.plan.candidates[3].name, "API");
  assert.equal(p.plan.candidates[1].id, fix.id);
  const next = read();
  next.entries[3].skills = ["evidence"];
  next.entries[3].mcp = ["node_version"];
  save(next);
  await assert.rejects(f.start(p), /STALE/);
  const updated = await f.preview();
  assert.equal(updated.plan.candidates[1].version, fix.version + 1);
  assert.deepEqual(updated.plan.candidates[1].mcp, [
    { serverId: "workhub", tools: ["node_version"] },
  ]);
  assert.equal(updated.plan.candidates[1].skills[0].name, "evidence");
  const removed = read();
  removed.entries.splice(3, 1);
  save(removed);
  await f.restart();
  await assert.rejects(f.preview(), /BOT_BINDING/);
  assert.equal(read().bindings.fix, fix.id);
  const restored = read();
  restored.bindings.fix = restored.entries[1].id;
  save(restored);
  assert.equal((await f.preview()).plan.candidates[1].id, "bot-002");
  assert.equal(f.service.runs().length, 0);
});
test("P1 rejects overreach, checks selected CLI authorization again on start", async (t) => {
  const f = await fixture(t);
  const read = () => settings(f.service, f.account).editor;
  const save = (editor: unknown) =>
    saveSettings(f.service, f.account, { editor });
  for (const invalid of [
    { skills: ["command"] },
    { mcp: ["write_file"] },
    { writes: "worktree" },
    { runtime: "other" },
    { role: "fix" },
  ]) {
    const editor = read();
    Object.assign(editor.entries[0], invalid);
    assert.throws(() => save(editor), /BOT_POLICY/);
  }
  const editor = read();
  editor.entries[2].runtime = "claude";
  save(editor);
  f.runner.inspect = async () => ({ version: "Claude test", reason: null });
  const p = await f.preview();
  assert.equal(p.plan.candidates[2].runtime.version, "Claude test");
  f.runner.inspect = async () => ({
    version: "Claude test",
    reason: "CLAUDE_LOGIN",
  });
  await assert.rejects(f.start(p), /CLAUDE_LOGIN/);
  await assert.rejects(f.preview(), /CLAUDE_LOGIN/);
  assert.equal(f.service.runs().length, 0);
});
test("P2 explicit pool freezes IDs and versions, rejects unavailable or changed pools before launch", async (t) => {
  const f = await fixture(t);
  const file = join(f.root, "checks.json");
  const config = JSON.parse(await readFile(file, "utf8"));
  const enroll = async (ids: string[]) => {
    config[f.issue.url].additionalBotIds = ids;
    await writeFile(file, JSON.stringify(config));
  };
  const { editor } = settings(f.service, f.account);
  editor.entries.push({ ...editor.entries[1], id: "new-ui", name: "UI" });
  const { editor: updated } = saveSettings(f.service, f.account, { editor });
  const extra = updated.entries.at(-1);
  assert.ok(extra);
  await enroll([]);
  assert.equal((await f.preview()).plan.candidates.length, 3);
  await enroll([extra.id]);
  const p = await f.preview();
  assert.equal(p.plan.candidates.length, 4);
  assert.equal(p.plan.candidates.at(-1)?.id, extra.id);
  await enroll([]);
  await assert.rejects(f.start(p), /STALE/);
  for (const ids of [["main-agent"], [extra.id, extra.id], ["bot-002"]]) {
    await enroll(ids);
    await assert.rejects(f.preview(), /BOT_POOL/);
  }
  await enroll([extra.id]);
  extra.enabled = false;
  saveSettings(f.service, f.account, { editor: updated });
  await assert.rejects(f.preview(), /BOT_POOL/);
  assert.equal(f.service.runs().length, 0);
});

test("P2 defaults include only enabled, same-capability custom Codex fixes for this account", async (t) => {
  const f = await fixture(t);
  const { editor } = settings(f.service, f.account);
  for (const [name, changes] of Object.entries({
    ui: {},
    server: {},
    off: { enabled: false },
    external: { runtime: "claude" as const },
    mcp: { mcp: ["node_version"] },
    skill: { skills: ["evidence"] },
    qa: { role: "review" as const },
  })) {
    editor.entries.push({
      ...editor.entries[1],
      id: "new-" + name,
      name,
      ...changes,
    });
  }
  const saved = saveSettings(f.service, f.account, { editor });
  const ids = saved.editor.entries.slice(3, 5).map((b) => b.id);
  assert.deepEqual(f.service.additionalBotIds(f.issue, f.account), ids);
  assert.deepEqual(
    f.service.additionalBotIds(f.issue, { ...f.account, login: "other" }),
    [],
  );
  const p = await f.preview();
  assert.deepEqual(
    p.plan.candidates.slice(3).map((b) => b.id),
    ids,
  );
  saved.editor.entries[3].enabled = false;
  saveSettings(f.service, f.account, { editor: saved.editor });
  await assert.rejects(f.start(p), /STALE/);
  assert.deepEqual(
    (await f.preview()).plan.candidates.slice(3).map((b) => b.id),
    ids.slice(1),
  );
});

test("FlowAgent freezes the coordinator runtime independently of Bots and invalidates old previews", async (t) => {
  const f = await fixture(t);
  const old = await f.preview();
  f.service.put("flowRuntime:" + digest(f.account), "claude");
  f.runner.inspect = async (kind) => {
    assert.equal(kind, "codex");
    return { version: "codex-fixture", reason: null };
  };
  await assert.rejects(f.start(old), /STALE/);
  const preview = f.runner.preview;
  f.runner.preview = async (account, issue, kind) => {
    assert.equal(kind, "claude");
    return { ...(await preview(account, issue)), runtime: "claude-fixture" };
  };
  const p = await f.preview();
  assert.equal(p.runtime, "claude-fixture");
  assert.ok(
    p.plan.candidates.every((c) => c.runtime.version === "codex-fixture"),
  );
  const observed: string[] = [];
  const run = f.service.flow.ai.run;
  f.service.flow.ai.run = async (input) => {
    observed.push(input.agent.runtime);
    return run(input);
  };
  await f.start(p);
  assert.equal((await f.wait()).status, "approval");
  assert.deepEqual(observed, ["claude"]);
});

test("scoped gateway refuses unlisted files, aliases and symlinks before mutation", async (t) => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } =
    await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { symlink } = await import("node:fs/promises");
  const root = await mkdtemp(join(tmpdir(), "wh-scope-"));
  const file = join(root, "config.json");
  await writeFile(join(root, "private.txt"), "original");
  await symlink("private.txt", join(root, "linked.txt"));
  await writeFile(
    file,
    JSON.stringify({
      root,
      write: true,
      writeFiles: ["ok.txt", "linked.txt"],
      commands: [],
      bindings: [],
      mcpServers: [],
      trace: join(root, "trace"),
    }),
  );
  const client = new Client({ name: "Workhub", version: "1" });
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  await client.connect(
    new StdioClientTransport({ ...nodeCommands.gateway(file), cwd: root }),
  );
  const write = (path: string) =>
    client.callTool({
      name: "write_file",
      arguments: { path, content: "updated" },
    });
  for (const path of ["private.txt", "linked.txt", "dir/../ok.txt"])
    assert.equal((await write(path)).isError, true);
  await write("ok.txt");
  assert.equal(await readFile(join(root, "ok.txt"), "utf8"), "updated");
  assert.equal(await readFile(join(root, "private.txt"), "utf8"), "original");
});

test("one scoped start runs baseline, retry, review, archive, push and draft readback", async (t) => {
  const f = await fixture(t, true, false, true);
  const { root, service, issue, account } = f;
  const policyFile = join(root, "checks.json");
  const plans = JSON.parse(await readFile(policyFile, "utf8"));
  const plan = plans[issue.url];
  Object.assign(plan, {
    steps: [["Read app.txt"]],
    scope: "Update app.txt",
    delivery: { title: "Update text", files: ["app.txt"] },
  });
  await writeFile(policyFile, JSON.stringify(plans));
  const remote = join(root, "remote.git");
  await exec("git", ["clone", "--bare", join(root, "repo"), remote]);
  // Only the Git transport and provider are local substitutes. All git objects and refs are real.
  const url = "https://github.com/" + issue.repo + ".git";
  const git = (await exec("which", ["git"])).trim();
  const bin = join(root, "bin");
  await mkdir(bin);
  await writeFile(
    join(bin, "git"),
    `#!/bin/bash
export GIT_ALLOW_PROTOCOL=file
args=("$@")
case " $* " in
 *" remote get-url --push origin "*|*" ls-remote --get-url ${url} "*) echo "${url}"; exit 0;;
esac
for i in "\${!args[@]}"; do
 if [[ "\${args[$i]}" == "${url}" ]];then args[$i]="${remote}";fi
done
exec "${git}" "\${args[@]}"
`,
    { mode: 0o700 },
  );
  const path = process.env.PATH;
  process.env.PATH = bin + ":" + path;
  t.after(() => {
    process.env.PATH = path;
  });
  const platform = f.runner.platform("GitHub");
  let draft:
      | import("../packages/providers/src/remote/drafts.ts").RemoteDraft
      | undefined,
    posts = 0,
    reads = 0;
  f.runner.platform = () => ({
    ...platform,
    account: async () => account,
    path: () => "/repo",
    async api(
      endpoint: string,
      mutation?: {
        fields: {
          title: string;
          head: string;
          draft: boolean;
          base: string;
          body: string;
        };
      },
    ) {
      if (endpoint === "/repo") return { permissions: { push: true } };
      if (endpoint.includes("?")) return [];
      if (mutation) {
        posts++;
        const { fields } = mutation;
        const sha = (
          await exec(git, ["-C", remote, "rev-parse", fields.head])
        ).trim();
        draft = {
          title: fields.title,
          number: 42,
          html_url: "https://github.com/" + issue.repo + "/pull/42",
          draft: fields.draft,
          state: "open",
          head: { sha, ref: fields.head, repo: { full_name: issue.repo } },
          base: { ref: fields.base },
          user: { login: account.login },
          body: fields.body,
        };
      } else reads++;
      return draft;
    },
  });
  const p = await service.preview(account, issue, {
    criteria: plan.criteria,
    notes: "",
    publishDraft: true,
    autoFix: true,
  });
  assert.ok(p.autoFix);
  assert.equal(p.budget, 13);
  await f.start(p);
  const end = await f.wait();
  assert.equal((await service.flowDetail(end)).outcome, "pass");
  await service.deliveries.get(p.id);
  const result = await service.flowDetail(service.runs()[0]);
  assert.equal(
    result.delivery?.status,
    "draft",
    JSON.stringify(result.delivery),
  );
  assert.equal(result.approvals.length, 2);
  assert.ok(result.approvals.every((a) => a.comment.includes("FlowAgent")));
  assert.equal(posts, 1);
  assert.equal(reads, 1);
  assert.ok(draft?.head && draft.html_url);
  assert.equal(result.delivery.commit, draft.head.sha);
  assert.equal(draft.title, "chore: update text");
  assert.equal(
    (
      await exec(git, [
        "-C",
        remote,
        "show",
        "-s",
        "--format=%B",
        draft.head.sha!,
      ])
    ).trim(),
    draft.title,
  );
  assert.equal(
    (
      await exec(git, [
        "-C",
        remote,
        "show",
        "-s",
        "--format=%an %cn %ae %ce",
        draft.head.sha!,
      ])
    ).trim(),
    "demo demo 248+demo@users.noreply.github.com 248+demo@users.noreply.github.com",
  );
  assert.equal(draft.head.ref, "chore/issue-248-update-text");
  const { requireVerified } =
    await import("../apps/runner/src/verification/acceptance.ts");
  const state = await service.flow.view(result.flowId);
  assert.throws(
    () =>
      requireVerified(
        {
          ...result,
          publication: { ...result.publication, files: ["other.txt"] },
        },
        state,
      ),
    /APPROVAL/,
  );
  assert.throws(
    () => requireVerified({ ...result, autoFix: false }, state),
    /APPROVAL/,
  );
  assert.ok((await service.visualReport(result)).includes(draft.html_url));
});

for (const runtime of ["qoder", "claude-managed", "llm:" + "f".repeat(64)])
  test(
    runtime.slice(0, 5) +
      " dispatch pins the preview target and keeps Bot execution local",
    async (t) => {
      const f = await fixture(t);
      f.service.put("flowRuntime:" + digest(f.account), runtime);
      f.runner.inspect = async (kind) => {
        assert.equal(kind, "codex");
        return { version: "codex-fixture", reason: null };
      };
      const preview = f.runner.preview;
      f.runner.preview = async (account, issue, kind) => {
        assert.equal(kind, runtime);
        return {
          ...(await preview(account, issue)),
          runtime:
            runtime === "qoder"
              ? "Qoder Cloud Agents · v2 · fixture"
              : runtime === "claude-managed"
                ? "Claude Managed Agents · v2 · fixture"
                : "Cloud LLM · OpenAI · fixture",
        };
      };
      const p = await f.preview();
      const run = f.service.flow.ai.run;
      f.service.flow.ai.run = async (input) => {
        assert.equal(input.agent.runtime, runtime);
        assert.equal(input.agent.cloudTarget, p.runtime);
        assert.deepEqual(input.gatewayTools, []);
        return run(input);
      };
      await f.start(p);
      assert.equal((await f.wait()).status, "approval");
    },
  );
