import { incompleteRecord } from "./fixtures/record.ts";
import type { RunView } from "../apps/runner/acceptance.ts";
import { LocalRunner } from "../apps/runner/runner.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { exec } from "../packages/providers/platform.ts";
import { reportFor, requireVerified } from "../apps/runner/acceptance.ts";
import {
  checkDraft,
  publicationFor,
  requestFor,
  prepareCommit,
  pushDraftBranch,
} from "../apps/runner/delivery.ts";
import { FlowService } from "../apps/runner/flow.ts";
const issue = { number: 16, repo: "group/sub/demo" };
const config = {
  scope: "Test only",
  delivery: { files: ["index.js"], title: "Notify listeners" },
};
const plan = [
  { id: "AC-1", steps: ["Scroll"], expected: "Event", checks: ["test"] },
];
const row = {
  base: "base",
  criteria: plan.map((row) => row.expected),
  publication: publicationFor(issue, config, plan),
  issue,
  acceptancePlan: plan,
  scope: config.scope,
  branch: "main",
  id: "123",
};
function state() {
  return incompleteRecord<RunView>({
    id: "run",
    status: "completed",
    currentOutcome: "pass",
    outcome: "pass",
    review: { outcome: "pass" },
    freshness: "current",
    baseCommit: "base",
    checkSnapshot: "tree",
    verifiedSnapshot: "tree",
    acceptanceSnapshot: "tree",
    attempts: [
      { id: "first" },
      {
        id: "write",
        stepId: "fix",
        startedAt: "2",
        definition: { capabilityProfile: "workspace-write" },
      },
      { id: "last" },
    ],
    approvals: [
      {
        status: "approved",
        stepId: "fix",
        attemptId: "write",
        decisionAt: "1",
      },
    ],
    currentAssessments: [
      { criterionId: "AC-1", outcome: "pass", evidenceIds: ["after"] },
    ],
    evidence: [
      {
        criterionId: "AC-1",
        attemptId: "first",
        id: "before",
        passed: false,
        snapshotId: "original",
        checkId: "run-test",
        output: "password=secret /Users/person/demo",
      },
      {
        criterionId: "AC-1",
        attemptId: "last",
        id: "after",
        passed: true,
        snapshotId: "tree",
        checkId: "run-test",
      },
    ],
  });
}
test("P3 keeps baseline failures, redacts outputs and invalidates stale results", () => {
  const s = state(),
    [entry] = requireVerified(row, s);
  assert.equal(entry.observations[0].before, true);
  assert.doesNotMatch(entry.observations[0].output, /secret|person/);
  assert.equal(entry.observations[1].current, true);
  s.freshness = "changed";
  assert.equal(reportFor(row, s)[0].result, "blocked");
  assert.throws(() => requireVerified(row, s), /EVIDENCE/);
});
test("P4 cannot publish without verified evidence and the original approval", () => {
  for (const edit of [
    (s: RunView) => (s.approvals = []),
    (s: RunView) => (s.approvals[0].decisionAt = "3"),
    (s: RunView) => s.evidence.shift(),
    (s: RunView) => (s.evidence[1].attemptId = "missing"),
    (s: RunView) => (s.evidence[1].attemptId = "write"),
    (s: RunView) => (s.evidence[1].snapshotId = "old"),
    (s: RunView) => (s.review!.outcome = "fail"),
    (s: RunView) => (s.baseCommit = "other"),
    (s: RunView) => (s.verifiedSnapshot = null),
  ]) {
    const s = state();
    edit(s);
    assert.throws(() => requireVerified(row, s));
  }
});
test("P4 sends provider-specific draft fields without private instructions", () => {
  const payload = (provider: string) =>
    requestFor(
      { ...row, account: { provider }, notes: "private detail" },
      "abc",
    );
  assert.equal(payload("GitHub").draft, true);
  assert.match(String(payload("GitLab").title), /^Draft: /);
  assert.equal(payload("GitLab").target_branch, "main");
  assert.doesNotMatch(
    JSON.stringify(payload("GitHub")),
    /private detail|localhost/,
  );
  for (const f of [
    ".env.local",
    "../other",
    ".github/workflows/publish.yml",
    "a.pem",
  ])
    assert.throws(() =>
      publicationFor(
        issue,
        { ...config, delivery: { ...config.delivery, files: [f] } },
        plan,
      ),
    );
});
test("P4 uses an isolated index and denies unapproved files without touching HEAD", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wh-publish-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cmd = (...args: string[]) => exec("git", args, { cwd: root });
  await cmd("init", "-q");
  await writeFile(join(root, "index.js"), "old\n");
  await cmd("add", "index.js");
  await cmd(
    "-c",
    "user.email=test@localhost",
    "-c",
    "user.name=Test",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-qm",
    "base",
  );
  const base = (await cmd("rev-parse", "HEAD")).trim();
  const git = (...args: string[]) =>
    exec("git", args, {
      cwd: root,
      env: {
        ...process.env,
        GIT_INDEX_FILE: join(root, ".git", "draft-index"),
      },
    });
  await writeFile(join(root, "index.js"), "new\n");
  const commit = await prepareCommit({ ...row, base }, {}, git);
  assert.equal(await cmd("show", commit + ":index.js"), "new\n");
  assert.equal((await cmd("rev-parse", "HEAD")).trim(), base);
  assert.equal(await cmd("diff", "--cached"), "");
  const remote = join(root, ".git", "test-remote.git");
  await cmd("init", "--bare", remote);
  const draft = { ...row, base, publishDraft: true };
  await assert.rejects(
    pushDraftBranch(git, remote, { ...draft, publishDraft: false }, commit),
    /APPROVAL/,
  );
  await assert.rejects(
    pushDraftBranch(
      git,
      remote,
      { ...draft, branch: draft.publication.branch },
      commit,
    ),
    /STALE/,
  );
  await pushDraftBranch(git, remote, draft, commit);
  const head = async () =>
    (
      await cmd(
        "--git-dir=" + remote,
        "rev-parse",
        "refs/heads/" + draft.publication.branch,
      )
    ).trim();
  assert.equal(await head(), commit);
  const tree = (await cmd("rev-parse", commit + "^{tree}")).trim();
  const child = async (parent: string) =>
    (
      await cmd(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@localhost",
        "commit-tree",
        tree,
        "-p",
        parent,
        "-m",
        "continue",
      )
    ).trim();
  await assert.rejects(pushDraftBranch(git, remote, draft, await child(base)));
  const continuation = {
    ...draft,
    base: commit,
    publication: {
      ...draft.publication,
      previous: "https://example.org/pull/1",
    },
  };
  const next = await child(commit);
  await pushDraftBranch(git, remote, continuation, next);
  assert.equal(await head(), next);
  await assert.rejects(
    pushDraftBranch(git, remote, continuation, await child(base)),
    /STALE/,
  );
  assert.equal(await head(), next);
  await writeFile(join(root, "extra"), "private");
  await assert.rejects(prepareCommit({ ...row, base }, {}, git), /FILES/);
});
test("P4 restart never replays a pending push", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wh-resume-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const service = new FlowService(root, new LocalRunner(root));
  service.put("run:123", {
    ...row,
    delivery: { status: "pushing", commit: "abc" },
  });
  await service.close();
  const restored = new FlowService(root, new LocalRunner(root));
  try {
    const run = restored.get("run:123");
    assert.equal(run.delivery.status, "unknown");
    assert.equal(run.delivery.commit, "abc");
    restored.scheduleDelivery(run);
    assert.equal(restored.deliveries.size, 0);
  } finally {
    await restored.close();
  }
});

test("P4 only continues the recorded draft at its verified head", () => {
  const r = {
    ...row,
    publication: {
      ...row.publication,
      previous: "https://git.example/group/sub/demo/-/merge_requests/8",
    },
    account: { login: "dev" },
  };
  const item = {
    draft: true,
    state: "opened",
    web_url: r.publication.previous,
    source_branch: r.publication.branch,
    target_branch: "main",
    sha: "abc",
    source_project_id: 1,
    target_project_id: 1,
    author: { username: "dev" },
  };
  checkDraft(r, item, false, "abc");
  for (const invalid of [
    { draft: false },
    { state: "closed" },
    { sha: "new" },
    { source_project_id: 2 },
    { author: { username: "other" } },
    { target_branch: "other" },
    { web_url: "https://other.invalid" },
  ]) {
    assert.throws(
      () => checkDraft(r, { ...item, ...invalid }, false, "abc"),
      /STALE/,
    );
  }
  const pr = {
    draft: true,
    state: "open",
    html_url: r.publication.previous,
    base: { ref: "main" },
    head: {
      repo: { full_name: issue.repo },
      ref: r.publication.branch,
      sha: "abc",
    },
    user: { login: "dev" },
  };
  checkDraft(r, pr, true, "abc");
  assert.throws(() => checkDraft(r, pr, true, "moved"), /STALE/);
});
test("P3 preserves manual observations with their own snapshot", () => {
  const s = state();
  s.inputHash = "input";
  s.manualAssessments = ["old", "tree"].map((snapshotId) => ({
    criterionId: "AC-1",
    snapshotId,
    inputHash: "input",
    at: "now",
    outcome: "pass",
    reason: "confirmed",
    actor: "tester",
  }));
  assert.deepEqual(
    reportFor(row, s)[0].manual.map((x) => x.current),
    [false, true],
  );
});
