import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const generated = new Set(["node_modules", "dist", "coverage", ".tanstack"]);

async function javascriptFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && !generated.has(entry.name)) {
      if (
        directory !== "." ||
        ["apps", "packages", "tests"].includes(entry.name)
      )
        files.push(...(await javascriptFiles(path)));
    }
    if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) files.push(path);
  }
  return files;
}

test("application, workspace and test entry points use TypeScript", async () => {
  assert.deepEqual(await javascriptFiles("."), []);
});
