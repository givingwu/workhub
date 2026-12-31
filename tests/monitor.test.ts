import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { RunMonitor } from "../apps/runner/src/execution/monitor.ts";
import { FlowService } from "../apps/runner/src/execution/flow.ts";
import { Demo } from "../apps/server/src/demo/demo.ts";
import { createDispatch } from "../apps/server/src/services/service.ts";
import { createApp } from "../apps/server/src/routes/http.mts";
import { digest } from "../packages/agent/src/workflow/workflow.mts";

test("preview observations are bounded and project only recognized output", async (t) => {
  const monitor = new RunMonitor();
  monitor.line("first", "unit", "raw output");
  monitor.line("first", "unit", "PASS private details");
  monitor.browser("first", "case", "2 click invalid");
  monitor.code("first", "+ password = sensitive\n+ return true");
  assert.deepEqual(
    monitor.since("first", 0).map((f) => f.text),
    ["unit · ✓", "+ [redacted]\n+ return true"],
  );
  for (let i = 0; i < 50; i++)
    monitor.line("first", "unit", "ok " + i + " - sensitive");
  assert.equal(monitor.since("first", 0).length, 16);
  assert.equal(monitor.since("second", 0).length, 0);
  const dir = await mkdtemp(join(tmpdir(), "monitor-"));
  const trace = join(dir, "calls.jsonl");
  await writeFile(trace, '{"name":"write_file"}\n');
  const stop = monitor.observeWrites("second", trace, async () => "+ changed");
  t.after(async () => {
    stop();
    await rm(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 45 && !monitor.since("second", 0).length; i++)
    await delay(50);
  assert.equal(monitor.since("second", 0)[0]?.text, "+ changed");
});
test("monitor streams only the verified owner's frames and stops on account change", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "monitor-"));
  const adapter = new Demo(dir);
  const engine = new FlowService(dir, adapter);
  const platform = adapter.platform("GitHub");
  const account = await platform.account();
  const issue = await platform.one("sample/checkout", 91);
  engine.put("account", account);
  engine.put("run:one", { account, issue, flowId: "flow", id: "one" });
  engine.put("run:other", {
    account: { ...account, id: "other" },
    issue,
    flowId: "flow",
    id: "other",
  });
  const { app, close } = createApp(4321, createDispatch(engine, adapter));
  t.after(async () => {
    close();
    await engine.close();
    await rm(dir, { recursive: true, force: true });
  });
  const origin = "http://127.0.0.1:4321";
  const request = (ids: string[], owner = digest(account)) =>
    app.request(origin + "/api/monitor", {
      method: "POST",
      headers: {
        origin,
        host: "127.0.0.1:4321",
        "content-type": "application/json",
      },
      body: JSON.stringify({ owner, ids }),
    });
  assert.equal((await request(["other"])).status, 400);
  assert.equal((await request(["one"], "wrong")).status, 400);
  assert.equal((await request(Array(5).fill("one"))).status, 400);
  const response = await request(["one"]);
  assert.equal(response.status, 200);
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  await reader.read();
  engine.flow.monitor.test("flow", "unit", "RUN");
  const frame = JSON.parse((await reader.read()).value!);
  assert.equal(frame.id, "one");
  assert.equal(frame.text, "unit · RUN");
  engine.put("account", null);
  assert.equal((await reader.read()).done, true);
});

test("activity projects tool counts without arguments and keeps duplicate diffs out", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "activity-"));
  const trace = join(dir, "calls.jsonl");
  const monitor = new RunMonitor();
  monitor.code("a", "+ updated");
  await writeFile(
    trace,
    '{"type":"tool.called","name":"read_file","args":"private"}\n',
  );
  const stop = monitor.observeWrites("a", trace, undefined, (count) =>
    monitor.activity("a", "verification", count),
  );
  t.after(async () => {
    stop();
    await rm(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 45 && monitor.since("a", 0).length < 2; i++)
    await delay(50);
  monitor.code("a", "+ updated");
  monitor.browser("a", "case", "1 aim,10,1,10,10 /9j/AA==");
  assert.deepEqual(
    monitor.since("a", 0).map((f) => f.text),
    ["+ updated", "verification 1"],
  );
});

test("skill activity distinguishes repeated index lookups, reads and verified usage", async () => {
  const { observeSkills } =
    await import("../apps/runner/src/execution/skill-activity.ts");
  const monitor = new RunMonitor();
  const track = observeSkills((kind, name, proof) =>
    monitor.skill("a", "Fix", kind, name, proof),
  );
  const skillId = "pstack:principle-prove-it-works";
  const path = "skills/principle-prove-it-works/SKILL.md";
  const id = "artifact-50fee1a0-05e3-4d01-91ac-de922beb837a";
  track.event("skill.loaded", { skillId });
  const index = { name: "read_pstack", status: "succeeded", args: {} };
  // The live tail missed the first index request.
  track.trace(index);
  track.trace({ ...index, args: { path } });
  track.event("tool.called", index);
  track.event("tool.called", index);
  track.event("tool.called", { ...index, args: { path } });
  track.event("tool.called", {
    ...index,
    args: { path: "/private/unlisted.md" },
  });
  track.event("tool.called", { ...index, args: { path }, status: "failed" });
  track.report("Applied " + skillId + " " + id);
  const rows = () =>
    monitor.since("a", 0).find((f) => f.kind === "skills")!.skills!;
  assert.deepEqual(
    rows().map((r) => [r.kind, r.count]),
    [
      ["index", 2],
      ["document", 1],
      ["loaded", 1],
    ],
  );
  track.event("tool.called", {
    name: "read_artifact",
    status: "succeeded",
    args: { id },
  });
  track.report("Applied " + skillId + " " + id);
  for (let i = 0; i < 50; i++) monitor.test("a", "case", "RUN");
  assert.equal(rows()[0].proof, id);
  assert.equal(rows()[0].kind, "cited");
  assert.equal(monitor.since("a", 0).length, 16);
  assert.equal(monitor.since("b", 0).length, 0);
  assert(!JSON.stringify(rows()).includes("unlisted"));
});

test("discovered skills require both a successful document read and a cited artifact", async () => {
  const { observeSkills } =
    await import("../apps/runner/src/execution/skill-activity.ts");
  const events: string[] = [];
  const tracker = observeSkills((kind) => events.push(kind));
  const id = "artifact-50fee1a0-05e3-4d01-91ac-de922beb837a";
  const report = "Applied pstack:how " + id;
  tracker.event("tool.called", {
    name: "read_artifact",
    status: "succeeded",
    args: { id },
  });
  tracker.event("tool.called", {
    name: "read_pstack",
    status: "succeeded",
    args: { query: "how" },
  });
  const doc = { name: "read_pstack", args: { path: "skills/how/SKILL.md" } };
  tracker.event("tool.called", { ...doc, status: "failed" });
  tracker.report(report);
  assert.deepEqual(events, ["index"]);
  tracker.event("tool.called", { ...doc, status: "succeeded" });
  tracker.report("Applied pstack:why " + id);
  tracker.report(report.replace("50fee", "60fee"));
  assert.deepEqual(events, ["index", "document"]);
  tracker.report(report);
  tracker.report(report);
  assert.deepEqual(events, ["index", "document", "cited"]);
});

test("a returned preview is not a load or read and only supports a matching evidence citation", async () => {
  const { observeSkills } =
    await import("../apps/runner/src/execution/skill-activity.ts");
  const events: string[] = [];
  const tracker = observeSkills((kind, skill) =>
    events.push(kind + ":" + skill),
  );
  const id = "artifact-50fee1a0-05e3-4d01-91ac-de922beb837a";
  const call = {
    name: "read_pstack",
    status: "succeeded",
    args: { query: "guide" },
    excerpts: ["skills/technical-writing/SKILL.md", "skills/unlisted/SKILL.md"],
  };
  tracker.trace(call);
  tracker.event("tool.called", call);
  tracker.report("Applied pstack:technical-writing " + id);
  tracker.event("tool.called", {
    name: "read_artifact",
    status: "succeeded",
    args: { id },
  });
  tracker.report(
    "Applied pstack:unlisted " + id + "\nApplied pstack:how " + id,
  );
  assert.deepEqual(events, ["index:"]);
  tracker.report("Applied pstack:technical-writing " + id);
  assert.deepEqual(events, ["index:", "cited:pstack:technical-writing"]);
});

test("a suggested procedure alone counts as neither a load, lookup nor use", async () => {
  const { observeSkills } =
    await import("../apps/runner/src/execution/skill-activity.ts");
  const events: string[] = [];
  const tracker = observeSkills((kind, id) => events.push(kind + ":" + id));
  const id = "artifact-50fee1a0-05e3-4d01-91ac-de922beb837a";

  tracker.report("Applied pstack:how " + id + " traced source");
  tracker.event("tool.called", {
    name: "read_artifact",
    args: { id },
    status: "succeeded",
  });
  tracker.report("Applied pstack:why " + id + " checked history");
  assert.deepEqual(events, []);
  tracker.report("Applied pstack:how " + id + " traced source");
  assert.deepEqual(events, []);
});
