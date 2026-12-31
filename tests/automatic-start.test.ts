import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openIndex } from "../packages/database/src/index.mts";
import { automaticStarts } from "../apps/server/src/services/automatic-start.ts";
import { contracts } from "../packages/contracts/src/api/api.mts";

test("lost responses and retries resolve the original completed run, even after restart", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wh-start-"));
  const file = join(root, "index.sqlite");
  let store = openIndex(file);
  t.after(async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  const input = contracts.autostart.input.parse({
    owner: "owner",
    repo: "org/repo",
    number: 20,
    requestId: randomUUID(),
    lang: "zh",
    notes: "",
    authorizeDraft: true,
  });
  const starts = automaticStarts(store);
  const gate = Promise.withResolvers<void>();
  const run = { id: randomUUID(), status: "finished" };
  let writes = 0;
  const find = (id: string) => (id === run.id && writes ? run : undefined);
  const launch = async (bind: (id: string) => void) => {
    bind(run.id);
    await gate.promise;
    writes++;
    return run;
  };
  const original = starts.start(input, find, launch);
  assert.equal(starts.lookup(input).planning, true);
  await assert.rejects(starts.start(input, find, launch), /ACTIVE/);
  gate.resolve();
  await original;
  store.close();
  store = openIndex(file);
  const restarted = automaticStarts(store);
  assert.deepEqual(await restarted.start(input, find, launch), run);
  assert.equal(restarted.lookup(input).receipt?.runId, run.id);
  for (const change of [
    { owner: "other" },
    { repo: "org/another" },
    { number: 21 },
    { requestId: randomUUID() },
  ]) {
    assert.ok(!restarted.lookup({ ...input, ...change }).receipt);
  }
  await assert.rejects(
    restarted.start({ ...input, notes: "changed" }, find, launch),
    /STALE/,
  );
  await assert.rejects(
    restarted.start(input, () => undefined, launch),
    /STALE/,
  );
  assert.equal(writes, 1);
  await restarted.start({ ...input, requestId: randomUUID() }, find, launch);
  assert.equal(writes, 2);
});
