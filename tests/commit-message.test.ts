import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkMessage,
  commitMessage,
} from "../apps/runner/src/delivery/commit-message.ts";
import { publicationFor } from "../apps/runner/src/delivery/delivery.ts";

test("delivery uses Workhub commitlint and retains scope, breaking marker and CI tag", async () => {
  const normalized = commitMessage(
    "Draft: FIX(Table)!: Handle scroll offsets.",
    "fix",
  );
  assert.equal(normalized, "fix(table)!: handle scroll offsets");
  await checkMessage(normalized);
  const long = commitMessage(
    "Document " + "sort ".repeat(30) + "[skip ci]",
    "docs",
  );
  assert.ok(long.length <= 100);
  assert.match(long, /^docs: document .*\[skip ci\]$/);
  await checkMessage(long);
  const issue = { number: 16, title: "支持排序" };
  const request = publicationFor(
    issue,
    {
      scope: "Table",
      delivery: { title: "Add sorting support", files: ["README.md"] },
    },
    [{ id: "AC-1", expected: "Works", checks: ["test"], steps: ["Sort"] }],
  );
  assert.equal(request.title, "feat: add sorting support");
  assert.equal(request.branch, "feat/issue-16-add-sorting-support");
  await checkMessage(request.title);
});
test("invalid headers are blocked, including messages commitlint normally ignores", async () => {
  for (const title of [
    "Update documentation",
    "fix: Bad subject.",
    "feat: ",
    "custom: update docs",
    "v1.0.0",
    "feat: update\n\nprivate notes",
    "chore: " + "x".repeat(101),
  ]) {
    await assert.rejects(checkMessage(title), /DRAFT_TITLE/);
  }
  assert.throws(
    () => commitMessage("feat: add a column", "fix"),
    /DRAFT_TITLE/,
  );
});
