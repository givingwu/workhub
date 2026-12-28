import assert from "node:assert/strict";
import { test } from "vitest";
import { inspectScripts } from "./inspect.ts";

test("Git reads scripts and lockfiles exclusively from the preview commit", async () => {
  const preview = { repoRoot: "/sample project", baseCommit: "abc123" };
  const calls: string[][] = [];
  const result = await inspectScripts(async (owner, args) => {
    assert.equal(owner, "scripts");
    calls.push(args);
    if (args.includes("show"))
      return JSON.stringify({
        scripts: { "test:unit": "example", build: "example" },
      });
    return args.includes("package.json") ? "package.json" : "pnpm-lock.yaml";
  }, preview);
  assert.equal(calls.length, 3);
  for (const args of calls) {
    assert.deepEqual(args.slice(0, 2), ["-C", preview.repoRoot]);
    assert.ok(
      args.includes(preview.baseCommit) ||
        args.includes(preview.baseCommit + ":package.json"),
    );
  }
  assert.deepEqual(result.scripts, [
    {
      name: "test:unit",
      command: ["pnpm", "run", "test:unit"],
      selected: true,
    },
    { name: "build", command: ["pnpm", "run", "build"], selected: false },
  ]);
});

test("Git stops after tree inspection when no manifest exists", async () => {
  let reads = 0;
  const result = await inspectScripts(
    async () => {
      reads++;
      return "";
    },
    { repoRoot: "/empty", baseCommit: "abc123" },
  );
  assert.deepEqual(result.scripts, []);
  assert.equal(reads, 1);
});
