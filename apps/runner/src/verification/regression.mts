// Project code and generated scenarios execute inside a fresh WASM heap. No host functions.
import { transformSync } from "esbuild";
import { getQuickJS } from "quickjs-emscripten";
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import { resolve, sep, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

// These packages come from the runner lockfile, never the target checkout.
const libraries = new Map([
  ["vue", "vue/dist/vue.runtime.esm.js"],
  ["vue-router", "vue-router/dist/vue-router.esm.js"],
  ["path-to-regexp", "path-to-regexp"],
]);
function librarySource(name: string, entry: string) {
  const text = readFileSync(new URL(import.meta.resolve(entry)), "utf8");
  return name === "path-to-regexp"
    ? "const module={exports:{}};\n" +
        text +
        "\nexport { parse, compile, tokensToRegExp, tokensToFunction, match, regexpToFunction }; export default module.exports;"
    : "const process={env:{NODE_ENV:'development'}};\n" + text;
}
export const sourcePath = z
  .string()
  .max(180)
  .refine((path) => !path.endsWith(".d.ts"))
  .refine((path) => !/(?:^|\/)(?:node_modules|vendor|dist|build)\//.test(path))
  .regex(
    /^(?:README\.md|(?:src|lib|packages)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[\w-]+)*\.(?:m?[jt]s|[jt]sx|vue|css))$/,
  );
export const scenario = z
  .object({
    test: z.string().min(10).max(4200),
    expected: z.string().min(1).max(800),
    mocks: z
      .array(
        z
          .object({
            module: z
              .string()
              .min(1)
              .max(160)
              .regex(/^[a-zA-Z0-9_./-]+$/),
            source: z.string().max(1200),
          })
          .strict(),
      )
      .max(6),
  })
  .strict();
type Scenario = z.infer<typeof scenario>;

export function readSource(path: string) {
  const root = realpathSync(process.cwd());
  const file = resolve(root, sourcePath.parse(path));
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (
    !stat.isFile() ||
    stat.size > 180000 ||
    !realpathSync(file).startsWith(root + sep) ||
    realpathSync(file) !== file
  )
    throw Error("Invalid source path");
  return readFileSync(file, "utf8");
}
export async function evaluate(
  test: Scenario,
  read: (path: string) => string | undefined,
) {
  const expected: unknown = JSON.parse(test.expected);
  const runtime = (await getQuickJS()).newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = Date.now() + 1200;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const loaded = new Set<string>();
  const mocks = new Map(test.mocks.map((m) => [m.module, m.source]));
  runtime.setModuleLoader(
    (name) => {
      const entry = libraries.get(name);
      if (entry) {
        loaded.add(name);
        return librarySource(name, entry);
      }
      const mock = mocks.get(name);
      if (mock !== undefined) return mock;
      for (const path of [
        name,
        name + ".js",
        name + ".ts",
        name + ".mts",
        name + ".mjs",
        name + "/index.ts",
        name + "/index.js",
      ]) {
        if (!sourcePath.safeParse(path).success) continue;
        const source = read(path);
        if (source === undefined) continue;
        loaded.add(path);
        if (path === "README.md")
          return "export default " + JSON.stringify(source) + ";";
        return (
          "const process={env:{NODE_ENV:'development'}};\n" +
          (/\.m?ts$/.test(path)
            ? transformSync(source, { loader: "ts", format: "esm" }).code
            : source)
        );
      }
      throw Error("Missing module: " + name);
    },
    (parent, spec) => {
      const name = spec.startsWith(".")
        ? posix.join(posix.dirname(parent), spec)
        : spec;
      if (mocks.has(name) || libraries.has(name)) return name;
      for (const path of [
        name,
        name + ".js",
        name + ".ts",
        name + ".mts",
        name + ".mjs",
        name + "/index.ts",
        name + "/index.js",
      ]) {
        if (sourcePath.safeParse(path).success && read(path) !== undefined)
          return path;
      }
      return name;
    },
  );
  const context = runtime.newContext();
  try {
    context
      .unwrapResult(
        context.evalCode(
          "globalThis.console={log(){},warn(){},error(){},info(){}}",
        ),
      )
      .dispose();
    const result = context.unwrapResult(
      context.evalCode(test.test, "case.js", { type: "module" }),
    );
    try {
      context.unwrapResult(runtime.executePendingJobs(2048));
      if (runtime.hasPendingJob()) throw Error("Microtask budget exceeded");
      const value = context.dump(result);
      if (
        !value ||
        !Object.hasOwn(value, "default") ||
        ![...loaded].some((name) => !libraries.has(name))
      )
        throw Error(
          "Test must import real source and export default a synchronous JSON observation",
        );
      const actual: unknown = value.default;
      if (JSON.stringify(actual)?.length > 2048)
        throw Error("Oversized observation");
      return {
        passed: isDeepStrictEqual(actual, expected),
        actual,
        expected,
        loaded: [...loaded],
      };
    } finally {
      result.dispose();
    }
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

if (import.meta.main) {
  try {
    const test = scenario.parse(JSON.parse(process.argv[2]));
    const result = await evaluate(test, readSource);
    console.log(JSON.stringify(result));
    if (!result.passed) process.exitCode = 1;
  } catch (e) {
    console.error("Invalid regression: " + String(e).slice(0, 300));
    process.exitCode = 2;
  }
}
