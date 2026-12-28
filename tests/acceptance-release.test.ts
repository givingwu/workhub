import { incompleteRecord } from "./fixtures/record.ts";
import type { RunView } from "../apps/runner/src/verification/acceptance.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuration } from "../apps/runner/src/verification/plan.ts";
import { evidenceMetrics } from "../apps/runner/src/reports/metrics.ts";

test("a trusted Vue project derives checks from issue tasks without inheriting write permissions", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wh-ui-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "node_modules/@vue/cli-service/bin"), {
    recursive: true,
  });
  await writeFile(
    join(root, "node_modules/@vue/cli-service/bin/vue-cli-service.js"),
    "",
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ scripts: { serve: "vue-cli-service serve" } }),
  );
  const repo = "https://example.org/a/b/c";
  await writeFile(
    join(root, "checks.json"),
    JSON.stringify({
      [repo]: { browser: { root }, delivery: { title: "ignored" } },
    }),
  );
  const issue = {
    url: repo + "/-/issues/9",
    body: '- [ ] 点击「提交」后显示「完成」\n- [ ] Click "Test" then see "Done"',
  };
  const result = configuration(root, issue);
  assert.ok(result);
  assert.equal(result.checks.length, 2);
  assert.ok(result.checks.every((c) => c.requireScreenshot));
  assert.equal(result.delivery, undefined);
  assert.equal(
    configuration(root, { ...issue, body: issue.body + "\n- [ ] other" }),
    undefined,
  );
  assert.equal(
    configuration(root, {
      ...issue,
      url: "https://different.org/a/b/c/-/issues/9",
    }),
    undefined,
  );
});
test("metrics count current traceable conditions and repeated assignments, not stale checks", async () => {
  const state = incompleteRecord<RunView>({
    id: "s",
    freshness: "current",
    input: { criteria: [{ id: "AC-1", required: true }] },
    attempts: [{ id: "a" }],
    currentAssessments: [{ criterionId: "AC-1", evidenceIds: ["e"] }],
    checkSnapshot: "tree",
    evidence: [
      {
        criterionId: "AC-1",
        attemptId: "a",
        id: "e",
        snapshotId: "tree",
        artifactIds: ["file"],
      },
    ],
  });
  const engine = {
    flow: { view: async () => state },
    storage: { events: () => [{ type: "react.repeated" }] },
  };
  const runs = [{ flowId: "s", status: "review", criteria: ["one"] }];
  assert.deepEqual(await evidenceMetrics(engine, runs), {
    samples: 1,
    traced: 1,
    required: 1,
    repeats: 1,
  });
  state.freshness = "changed";
  assert.equal((await evidenceMetrics(engine, runs)).traced, 0);
});
