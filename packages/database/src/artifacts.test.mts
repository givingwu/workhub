import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { createArtifacts } from "./artifacts.ts";

test("artifact reads verify content and isolate storage roots", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "workhub-artifacts-"));
  t.onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const storage = createArtifacts(directory);
  const artifact = storage.artifact("sample", undefined, "report", "passed");
  assert.equal(storage.readArtifact(artifact).toString(), "passed");
  assert.throws(
    () => storage.readArtifact({ ...artifact, relativePath: "../other" }),
    /Invalid artifact/,
  );
  writeFileSync(join(directory, artifact.relativePath), "edited");
  assert.throws(() => storage.readArtifact(artifact), /integrity/);
});
