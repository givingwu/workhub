import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { FlowService } from "../../apps/runner/src/execution/flow.ts";
import { exec } from "../../packages/providers/src/remote/platform.ts";
import { digest as sourceDigest } from "../../packages/contracts/src/digest.mts";
import { Demo } from "../../apps/server/src/demo/demo.ts";
import { digest } from "../../packages/agent/src/workflow/workflow.mts";

export async function fixture(
  t: { after(cleanup: () => Promise<void>): void },
  retry: boolean | "still-failing" = false,
  liveResearch = false,
  autonomous = false,
  coding?: { spec: string; source: string; command: string[] },
) {
  const root = await mkdtemp(join(tmpdir(), "wh-agent-"));
  let svc: FlowService;
  t.after(async () => {
    try {
      await svc?.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  const runner = new Demo(),
    platform = runner.platform("GitHub"),
    account = await platform.account(),
    issue = platform.issues[6];
  if (coding) {
    issue.title = "Repair src/solve.js";
    issue.body = coding.spec;
  }
  if (autonomous) account.id = "248"; // Simulate a numeric GitHub account ID for commit attribution.
  const repo = join(root, "repo");
  const git = (...args: string[]) =>
    exec("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: repo });
  await mkdir(repo);
  await git("init", "-b", "main");
  if (coding) {
    await mkdir(join(repo, "src"));
    await writeFile(join(repo, "src/solve.js"), coding.source);
  } else await writeFile(join(repo, "app.txt"), "before");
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
  const criteria = [coding?.spec ?? "app.txt should contain after"];
  await writeFile(
    join(root, "checks.json"),
    JSON.stringify({
      [issue.url]: {
        criteria,
        checks: [
          {
            id: "check-text",
            criterionIds: ["AC-1"],
            command: coding?.command ?? [
              process.execPath,
              "-e",
              'require("node:assert").equal(require("fs").readFileSync("app.txt","utf8"),"after")',
            ],
          },
        ],
      },
    }),
  );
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
              : retry === "still-failing"
                ? ["fix", "verify", "fix", "verify", null]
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
            : retry === "still-failing"
              ? "stop"
              : "finish",
          assignment: next || "",
          reason: "Fixture step",
        });
      } else if (input.write) {
        assert.equal(input.agent.name, "Custom Author");
        writes++;
        await writeFile(
          join(input.cwd, "app.txt"),
          retry && writes === 1
            ? "incomplete"
            : retry === "still-failing"
              ? "still-incomplete"
              : "after",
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
  async function wait() {
    for (let k = 0; k < (coding ? 7200 : liveResearch ? 3600 : 200); k++) {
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
