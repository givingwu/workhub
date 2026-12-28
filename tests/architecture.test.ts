import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { checkArchitecture } from "../scripts/architecture.ts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "workhub-architecture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function workspace(
    id: string,
    deps: string[] = [],
    source = "",
    entries: Record<string, unknown> = { ".": "./src/index.ts" },
  ) {
    const dir = join(
      root,
      ["server", "web", "runner"].includes(id) ? "apps" : "packages",
      id,
    );
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "@workhub/" + id,
        exports: entries,
        dependencies: Object.fromEntries(
          deps.map((dep) => ["@workhub/" + dep, "workspace:*"]),
        ),
      }),
    );
    writeFileSync(join(dir, "src/index.ts"), source);
    return dir;
  }
  return { workspace, check: () => checkArchitecture(root) };
}
test("only explicit public subpaths of declared dependencies are available", (t) => {
  const { workspace, check } = fixture(t);
  workspace("contracts");
  workspace("agent", [], 'import "@workhub/contracts"');
  assert.throws(check, /Undeclared dependency/);
  workspace(
    "agent",
    ["contracts"],
    'export * from "@workhub/contracts/src/index.ts"',
  );
  assert.throws(check, /Private import/);
  workspace("agent", ["contracts"], 'import("../../contracts/src/index.ts")');
  assert.throws(check, /Use public workspace exports/);
  workspace("agent", ["contracts"], 'import "@workhub/contracts"');
  assert.equal(check().workspaces, 2);
  workspace("contracts", [], "", { "./*": "./src/index.ts" });
  assert.throws(check, /Invalid public export/);
});
test("the browser can consume server API types without loading server code", (t) => {
  const { workspace, check } = fixture(t);
  workspace("server", [], "", { "./api": { types: "./src/index.ts" } });
  workspace(
    "web",
    ["server"],
    'import type {AppType} from "@workhub/server/api"',
  );
  check();
  workspace("web", ["server"], 'import("@workhub/server/api")');
  assert.throws(check, /Type-only import required/);
});
test("the manifest graph rejects forbidden layers and cycles even before code imports them", (t) => {
  const { workspace, check } = fixture(t);
  workspace("agent", ["runtime"]);
  workspace("runtime");
  assert.throws(check, /Forbidden dependency/);
  workspace("runtime", ["agent"]);
  assert.throws(check, /Circular dependency/);
});
test("static module cycles include re-exports but exclude erased types and lazy imports", (t) => {
  const { workspace, check } = fixture(t);
  const dir = workspace("web", [], 'export * from "@/view"');
  const view = join(dir, "src/view.tsx");
  writeFileSync(view, 'import "./index.ts"; export const view=<div/>;');
  assert.throws(check, /Circular dependency/);
  writeFileSync(
    view,
    'import type {T} from "./index.ts"; export const load=()=>import("./index.ts");',
  );
  check();
});
