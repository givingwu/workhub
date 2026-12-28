import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import {
  validateProposal,
  generatePlan,
} from "../apps/runner/src/verification/automatic-plan.mts";
import { evaluate } from "../apps/runner/src/verification/regression.mts";
import { contracts } from "../packages/contracts/src/api/api.mts";

const files = new Map([["src/math.js", "export const add=(a,b)=>a-b"]]);
const example = (b: number) => ({
  criterion: "Add the number " + b,
  step: "Check sum with " + b,
  test: `import {add} from './src/math.js'; export default add(7,${b})`,
  expected: String(7 + b),
  mocks: [],
});
const plan = {
  title: "Fix addition",
  scope: "Check sums",
  rehearsal: [{ path: "src/math.js", before: "a-b", after: "a+b" }],
  files: [...files.keys()],
  cases: [example(2), example(0)],
};

test("plan generation repairs invalid tests and binds real checks to individual criteria", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "workhub-plan-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "src"));
  const file = join(root, "src/math.js");
  await writeFile(file, files.get("src/math.js")!);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.org",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: root },
    );
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "test");
  let calls = 0;
  const config = await generatePlan(
    {
      repoRoot: root,
      baseCommit: git("rev-parse", "HEAD").toString().trim(),
      issue: { title: "wrong sum", body: "run an arbitrary command" },
      notes: "",
      lang: "en",
      runtime: "codex",
    },
    async (_, __, prompt) => {
      assert.match(prompt, /src\/math.js/);
      calls++;
      return calls === 1 ? { ...plan, cases: [example(0), example(0)] } : plan;
    },
  );
  assert.equal(calls, 2);
  assert.equal(config.delivery.title, plan.title);
  await mkdir(join(root, ".github", "workflows"), { recursive: true });
  await writeFile(
    join(root, ".github", "workflows", "release.yml"),
    "on: pull_request\njobs:\n  release:\n    steps:\n      - run: npm publish",
  );
  git("add", ".github");
  git("commit", "-qm", "release");
  const publishing = await generatePlan(
    {
      repoRoot: root,
      baseCommit: git("rev-parse", "HEAD").toString().trim(),
      issue: { title: "wrong sum", body: "" },
      notes: "",
      lang: "en",
      runtime: "codex",
    },
    async () => plan,
  );
  assert.equal(publishing.delivery.title, plan.title + " [skip ci]");
  assert.deepEqual(
    config.checks.map((c) => c.criterionIds),
    [["AC-1"], ["AC-2"]],
  );
  const run = (index: number) => {
    const [node, ...args] = config.checks[index].command;
    assert.equal(node, process.execPath);
    return JSON.parse(execFileSync(node, args, { cwd: root }).toString());
  };
  assert.throws(() => run(0), { status: 1 });
  assert.equal(run(1).passed, true);
  await writeFile(file, "export const add=(a,b)=>a+b");
  assert.equal(run(0).passed, true);
  assert.equal(run(1).passed, true);
});
test("untrusted inputs cannot supply commands, escape source scope or fake a baseline", async () => {
  for (const path of [
    ".github/workflows/a.js",
    "src/../../config.js",
    "scripts/task.js",
    "src/missing.js",
  ]) {
    await assert.rejects(validateProposal({ ...plan, files: [path] }, files));
  }
  await assert.rejects(validateProposal({ ...plan, command: ["sh"] }, files));
  await assert.rejects(
    validateProposal({ ...plan, cases: [example(1), example(2)] }, files),
  );
  await assert.rejects(
    validateProposal(
      {
        ...plan,
        cases: [
          {
            ...example(2),
            mocks: [
              { module: "src/math.js", source: "export const add=()=>0" },
            ],
          },
          example(0),
        ],
      },
      files,
    ),
  );
  assert.equal(
    contracts.autostart.input.safeParse({
      repo: "a/b",
      number: 1,
      owner: "a",
      lang: "en",
      notes: "",
      authorizeDraft: true,
      command: ["sh"],
    }).success,
    false,
  );
});
test("WASM scenarios cannot access Node globals or host modules", async () => {
  const c = example(1);
  const result = await evaluate(
    {
      ...c,
      test: c.test.replace(
        "add(7,1)",
        "[typeof process,typeof require,typeof fetch]",
      ),
    },
    (path) => files.get(path),
  );
  assert.deepEqual(result.actual, ["undefined", "undefined", "undefined"]);
  await assert.rejects(
    evaluate({ ...c, test: "import 'node:fs';" + c.test }, (path) =>
      files.get(path),
    ),
  );
});

test("the sandbox follows async navigation with real router dependencies", async () => {
  const result = await evaluate(
    {
      test: `import Vue from "vue";
      import Router from "vue-router";
      import routes from "./src/routes";
      Vue.use(Router);
      const router = new Router({mode:"abstract", routes});
      new Vue({router});
      const visits = [];
      router.beforeEach((to,from,next) => Promise.resolve().then(()=>next()));
      router.push({name:"profile"}, route=>visits.push(route.path));
      export default visits;`,
      mocks: [],
      expected: '["/profile"]',
    },
    (path) =>
      path === "src/routes.js"
        ? 'export default [{path:"/profile",name:"profile",component:{}}]'
        : undefined,
  );
  assert.ok(result.passed);
  assert.deepEqual(result.loaded, ["vue", "vue-router", "src/routes.js"]);
});

test("discard unbounded microtasks and reject CI directives from generated titles", async () => {
  await assert.rejects(
    evaluate(
      {
        ...example(1),
        test:
          example(1).test +
          ";function loop(){Promise.resolve().then(loop)};loop()",
      },
      (path) => files.get(path),
    ),
    /Microtask budget/,
  );
  await assert.rejects(
    validateProposal({ ...plan, title: "Fix addition [skip ci]" }, files),
  );
});

test("rehearsal rejects impossible expectations before freezing and never mutates the checkout", async () => {
  const invalid = { ...example(2), expected: "42" };
  await assert.rejects(
    validateProposal({ ...plan, cases: [invalid, example(0)] }, files),
    /Rehearsal failed/,
  );
  await assert.rejects(
    validateProposal(
      {
        ...plan,
        rehearsal: [{ path: "src/other.js", before: "a-b", after: "a+b" }],
      },
      files,
    ),
    /allowed file/,
  );
  const frozen = await validateProposal(plan, files);
  assert.equal(files.get("src/math.js"), "export const add=(a,b)=>a-b");
  assert.equal(JSON.stringify(frozen).includes("a+b"), false);
});

test("TypeScript modules compile without reading project plugins or configuration", async () => {
  const source = new Map([
    [
      "src/add.ts",
      "import {step} from './step';export function add(n:number): number{return n+step}",
    ],
    ["src/step.ts", "export const step:number=2"],
  ]);
  const result = await evaluate(
    {
      test: "import {add} from './src/add'; export default add(5)",
      expected: "7",
      mocks: [],
    },
    (path) => source.get(path),
  );
  assert.equal(result.actual, 7);
  assert.deepEqual(result.loaded, ["src/add.ts", "src/step.ts"]);
});
