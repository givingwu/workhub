import type {
  RunState,
  Event,
} from "../../packages/contracts/src/agent/contracts.mts";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

type Recorded = Omit<RunState, "events"> & {
  events: Array<Event & { payload: Record<string, unknown> }>;
};
type Expected = {
  url: string;
  allowed: { id: string; version: number; role: string }[];
};
// Read-only audit of a pre-registered cohort. Never substitute the latest Run.

const [folder, ...roots] = process.argv.slice(2);
assert.equal(roots.length, 2);
const read = (k: string) =>
  JSON.parse(readFileSync(join(folder, k + ".json"), "utf8"));
const matrix: Record<string, Expected> = read("matrix");
function load(root: string, id: string): Recorded {
  const db = new DatabaseSync(join(root, "flowtory/flowtory.sqlite"), {
    readOnly: true,
  });
  try {
    return JSON.parse(
      String(
        db.prepare("select state_json from runs where id=?").get(id)
          ?.state_json,
      ),
    );
  } finally {
    db.close();
  }
}
function audit(s: Recorded, expected: Expected, fixed: boolean) {
  assert.equal(s.status, "completed", s.id + " " + s.status);
  assert.ok([8, 13].includes(s.input.workflow.maxAssignments!));
  assert.equal(s.input.workflow.agents.length, 5);
  assert.ok(s.attempts.length <= s.input.workflow.maxAssignments!);
  const attempts = s.attempts.map((a) => {
    assert.equal(a.status, "succeeded");
    const bot = s.input.workflow.agents.find(
      (b) => b.id === a.definition!.agentId,
    );
    if (bot)
      assert.ok(
        expected.allowed.some(
          (b) =>
            b.id === bot.id && b.version === bot.version && b.role === bot.role,
        ),
      );
    const decision = s.events.find(
      (e) => e.type === "react.decision" && e.payload.target === a.stepId,
    )?.payload;
    assert.equal(decision?.bot, bot?.id);
    assert.ok(decision?.reason);
    return {
      role: bot?.role ?? "check",
      name: bot?.name,
      id: bot?.id,
      version: bot?.version,
      attempt: a.id,
      reason: decision.reason,
    };
  });
  const roles = attempts.map((a) => a.role);
  if (fixed) assert.deepEqual(roles, ["research", "fix", "check", "review"]);
  const writes = s.attempts.filter(
    (a) => a.definition!.capabilityProfile === "workspace-write",
  );
  assert.equal(writes.length, s.approvals.length);
  for (const w of writes) {
    const auth = s.approvals.find(
      (a) => a.attemptId === w.id && a.stepId === w.stepId,
    );
    assert.ok(auth?.decisionAt);
    assert.equal(auth.status, "approved");
    assert.ok(auth.decisionAt <= w.startedAt);
    assert.ok(auth.operationDigest && auth.snapshotId);
  }
  const valid = s.input.criteria.filter((c) =>
    s.assessments.some(
      (a) =>
        a.criterionId === c.id &&
        a.outcome === "pass" &&
        a.evidenceIds.length &&
        a.evidenceIds.every((id) =>
          s.evidence.some(
            (e) =>
              e.id === id &&
              e.criterionId === c.id &&
              e.passed &&
              e.snapshotId === s.verifiedSnapshot,
          ),
        ),
    ),
  );
  if (s.outcome === "pass") {
    assert.equal(s.review?.outcome, "pass");
    assert.equal(s.checkSnapshot, s.verifiedSnapshot);
    assert.equal(valid.length, s.input.criteria.length);
  }
  const events = (t: string) => s.events.filter((e) => e.type === t);
  for (const event of events("tool.called")) {
    if (event.payload.name === "write_file") {
      assert.ok(
        writes.some(
          (a) =>
            a.stepId === event.step &&
            a.startedAt <= event.at &&
            a.endedAt &&
            event.at <= a.endedAt,
        ),
      );
    }
  }
  assert.equal(events("react.repeated").length, 0);
  assert.equal(
    new Set(s.attempts.map((a) => a.stepId)).size,
    s.attempts.length,
  );
  const obs = events("react.observed");
  const repeats = roles.filter(
    (r, i) =>
      i &&
      r === roles[i - 1] &&
      obs[i].payload.progress === obs[i - 1].payload.progress,
  ).length;
  assert.ok(s.worktree && s.endedAt);
  const cwd = s.worktree;
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
    }).trim();
  assert.equal(git("rev-parse", "HEAD"), s.baseCommit);
  const files = git("diff", "--name-only", "HEAD").split("\n");
  assert.equal(git("ls-files", "--others", "--exclude-standard"), "");
  const elapsed = (from: string, to: string) =>
    Math.round((Date.parse(to) - Date.parse(from)) / 10) / 100;
  return {
    outcome: s.outcome,
    verified: valid.length,
    criteria: s.input.criteria.length,
    seconds: elapsed(s.createdAt, s.endedAt),
    checkoutToEnd: elapsed(events("checkout.started")[0].at, s.endedAt),
    approvalWait: s.approvals.map((a, i) =>
      elapsed(events("approval.requested")[i].at, a.decisionAt!),
    ),
    approvals: s.approvals.map((a) => a.status),
    repeats,
    files,
    attempts,
    evidence: s.evidence
      .filter((e) => e.snapshotId === s.verifiedSnapshot)
      .map((e) => e.id),
  };
}
const rows = [];
for (const [k, expected] of Object.entries(matrix)) {
  const runs = read(k);
  const [a, b] = roots.map((root, i) => load(root, runs[i].flowId));
  assert.equal(a.baseCommit, b.baseCommit);
  assert.equal(JSON.parse(a.input.task).url, expected.url);
  const hash = createHash("sha256");
  for (const key of [
    "project",
    "workflow",
    "task",
    "criteria",
    "checks",
    "userId",
  ]) {
    assert.deepEqual(
      a.input[key as keyof RunState["input"]],
      b.input[key as keyof RunState["input"]],
      key,
    );
    hash.update(JSON.stringify(a.input[key as keyof RunState["input"]]));
  }
  const [fixed, auto] = [a, b].map((s, i) => ({
    run: runs[i].id,
    ...audit(s, expected, !i),
  }));
  assert.deepEqual(fixed.files, auto.files);
  assert.equal(fixed.outcome, "pass");
  assert.equal(auto.outcome, "pass");
  assert.ok(auto.verified >= fixed.verified && auto.repeats <= fixed.repeats);
  assert.equal(auto.approvals.length, 1);
  assert.equal(fixed.approvals.length, 1);
  rows.push({
    issue: expected.url,
    base: a.baseCommit,
    inputDigest: hash.digest("hex"),
    fixed,
    auto,
  });
}
console.log(JSON.stringify(rows, null, 2));
