import { incompleteRecord } from "./fixtures/record.ts";
import type { RunView } from "../apps/runner/src/verification/acceptance.ts";
import type { Delivery, StoredRun } from "../apps/runner/src/run.types.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  rm,
  writeFile,
  symlink,
  truncate,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  reportVersion,
  readVisualReport,
} from "../apps/runner/src/reports/visual-report.ts";
import {
  archiveRoot,
  archiveReport,
  renderReport,
} from "../apps/runner/src/reports/visual-report.ts";
import { extractScreenshot } from "../apps/runner/src/verification/screenshot.mts";
import { FlowService } from "../apps/runner/src/execution/flow.ts";

test("visual attachments are optional, bounded and confined to run files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wh-report-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = randomUUID(),
    dir = join(root, "reports"),
    file = join(dir, id + ".html");
  assert.equal(await reportVersion(root, id), undefined);
  await mkdir(dir);
  await writeFile(file, "<h1>验收</h1>");
  assert.ok(await reportVersion(root, id));
  assert.equal(await readVisualReport(root, id), "<h1>验收</h1>");
  await assert.rejects(readVisualReport(root, "../reports/" + id));
  const other = randomUUID();
  await symlink(file, join(dir, other + ".html"));
  assert.equal(await reportVersion(root, other), undefined);
  await assert.rejects(readVisualReport(root, other));
  await truncate(file, 32 * 1024 * 1024 + 1);
  await assert.rejects(readVisualReport(root, id));
});

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=";
test("capture inline PNG without exposing the payload in assessment text", () => {
  assert.deepEqual(
    extractScreenshot("WORKHUB_SCREENSHOT=" + png + "\nresult"),
    { text: "result", image: png },
  );
  assert.equal(
    extractScreenshot("WORKHUB_SCREENSHOT=/tmp/other").image,
    undefined,
  );
  assert.equal(
    extractScreenshot("WORKHUB_SCREENSHOT=" + png.slice(0, 60)).image,
    undefined,
  );
});
test("archive separates run revisions, links attempts and invalidates stale results", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wh-archive-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const run = {
    id: randomUUID(),
    issue: { repo: "group/repo", number: 1 },
    criteria: ["<script>alert(1)</script>"],
  };
  const state = incompleteRecord<RunView>({
    revision: 4,
    status: "completed",
    freshness: "current",
    checkSnapshot: "b",
    attempts: [
      { id: "a" },
      { id: "write", definition: { capabilityProfile: "workspace-write" } },
      { id: "b" },
    ],
    currentAssessments: [
      { criterionId: "AC-1", outcome: "pass", evidenceIds: ["b"] },
    ],
    artifacts: ["a", "b"].map((id) => ({
      id,
      attemptId: id,
      kind: "screenshot",
    })),
    evidence: ["a", "b"].map((id) => ({
      id,
      criterionId: "AC-1",
      checkId: "sort",
      attemptId: id,
      snapshotId: id,
      passed: id === "b",
      output: "token=private",
      artifactIds: [id],
    })),
  });
  const read = () => Buffer.from(png);
  await archiveReport(root, run, state, read);
  const original = await readVisualReport(archiveRoot(root, state), run.id);
  assert.match(original, /fixed focus/);
  assert.equal(original.split("data:image/png").length, 3);
  assert.doesNotMatch(original, /private|<script>/);
  const delivered = {
    ...run,
    delivery: {
      status: "draft",
      url: "https://github.com/example/project/pull/42",
      commit: "abc123",
    },
  };
  await archiveReport(root, delivered, state, read);
  const final = await readVisualReport(
    archiveRoot(root, state, delivered),
    run.id,
  );
  assert.ok(final.includes(delivered.delivery.url));
  assert.ok(final.includes(delivered.delivery.commit));
  const stale: RunView = { ...state, freshness: "changed" };
  await archiveReport(root, run, stale, read);
  assert.match(
    await readVisualReport(archiveRoot(root, stale), run.id),
    /<small>阻塞/,
  );
  assert.equal(
    await readVisualReport(archiveRoot(root, state), run.id),
    original,
  );
  assert.match(
    renderReport(run, state, () => {
      throw Error("missing");
    }),
    /截图不可用/,
  );
});
test("archive failure blocks draft publication", async () => {
  const patches: Delivery[] = [];
  const service = {
    get: () => ({}),
    deliveries: new Map(),
    saveDelivery: (_: StoredRun, p: Delivery) => patches.push(p),
    ensureReport: async () => {
      throw Error("disk full");
    },
  };
  FlowService.prototype.scheduleDelivery.call(
    incompleteRecord<FlowService>(service),
    incompleteRecord<StoredRun>({
      id: "test",
      autoReport: true,
      publishDraft: true,
    }),
  );
  await service.deliveries.get("test");
  assert.deepEqual(patches.at(-1), { status: "blocked", reason: "REPORT" });
});
