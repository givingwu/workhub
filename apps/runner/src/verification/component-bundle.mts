import { build } from "esbuild";
import { transformSync } from "@babel/core";
import { createHash } from "node:crypto";
import {
  compileStyle,
  compileScript,
  compileTemplate,
  parse,
} from "@vue/compiler-sfc";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { sourcePath } from "./regression.mts";

export type Framework = "vue2" | "vue3" | "react" | "dom";
export type ReadSource = (path: string) => string | undefined;
const resolve = (name: string) => fileURLToPath(import.meta.resolve(name));
function singleFile(source: string, path: string) {
  const { descriptor, errors } = parse(source, { filename: path });
  const { script, scriptSetup, template, styles } = descriptor;
  if (
    errors.length ||
    [script, scriptSetup, template, ...styles].some((block) => block?.src) ||
    template?.lang ||
    styles.some((style) => style.lang || style.module)
  )
    throw Error("Unsupported SFC block: " + path);
  const id =
    "data-v-" + createHash("sha256").update(path).digest("hex").slice(0, 10);
  const scoped = styles.some((style) => style.scoped);
  const compiled =
    script || scriptSetup
      ? compileScript(descriptor, {
          id,
          genDefaultAs: "__workhub_sfc",
          fs: { fileExists: () => false, readFile: () => undefined },
        })
      : undefined;
  const view = template
    ? compileTemplate({
        id,
        scoped,
        source: template.content,
        filename: path,
        compilerOptions: { bindingMetadata: compiled?.bindings },
      })
    : undefined;
  if (view?.errors.length) throw Error("Invalid template");
  const contents = [
    compiled?.content ?? "const __workhub_sfc={};",
    view?.code,
    view && "__workhub_sfc.render=render;",
    scoped ? '__workhub_sfc.__scopeId="' + id + '";' : "",
    "export default __workhub_sfc;",
  ].join("\n");
  const css = styles
    .map((style) => {
      const compiledStyle = compileStyle({
        id,
        filename: path,
        source: style.content,
        scoped: style.scoped,
      });
      if (compiledStyle.errors.length) throw Error("Invalid component style");
      return compiledStyle.code;
    })
    .join("\n");
  return { contents, css };
}
export async function bundleComponent(
  fixture: string,
  framework: Framework,
  read: ReadSource,
) {
  const loaded = new Set<string>();
  const css = new Map<string, string>();
  const deps = new Map([
    [
      "vue",
      framework === "vue2"
        ? "vue/dist/vue.runtime.esm.js"
        : "vue3/dist/vue.runtime.esm-browser.js",
    ],
    [
      "@vue/babel-helper-vue-jsx-merge-props",
      "@vue/babel-helper-vue-jsx-merge-props",
    ],
    ["vue-size-observer", "vue-size-observer"],
    ["react", "react"],
    ["react-dom/client", "react-dom/client"],
    ["react/jsx-runtime", "react/jsx-runtime"],
  ]);
  const result = await build({
    entryPoints: ["fixture"],
    write: false,
    logLevel: "silent",
    bundle: true,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    tsconfigRaw: {},
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "pinned-source",
        setup(api) {
          api.onResolve({ filter: /^fixture$/ }, (args) =>
            args.kind === "entry-point"
              ? { path: "fixture", namespace: "snapshot" }
              : undefined,
          );
          api.onResolve(
            { filter: /.*/, namespace: "snapshot" },
            ({ path, importer }) => {
              const entry = deps.get(path);
              if (entry) return { path: resolve(entry) };
              if (
                !path.startsWith("./") &&
                !path.startsWith("../") &&
                !path.startsWith("@/")
              )
                throw Error("Unavailable dependency " + path);
              const name = path.startsWith("@/")
                ? "src/" + path.slice(2)
                : posix.join(posix.dirname(importer), path);
              for (const ext of [
                "",
                ".tsx",
                ".ts",
                ".jsx",
                ".js",
                ".mjs",
                ".mts",
                ".vue",
              ]) {
                for (const candidate of [name + ext, name + "/index" + ext]) {
                  if (
                    sourcePath.safeParse(candidate).success &&
                    read(candidate) !== undefined
                  )
                    return { path: candidate, namespace: "snapshot" };
                }
              }
              throw Error("Missing source " + name);
            },
          );
          api.onLoad({ filter: /.*/, namespace: "snapshot" }, ({ path }) => {
            if (path === "fixture") return { contents: fixture, loader: "tsx" };
            const source = read(path)!;
            loaded.add(path);
            if (path.endsWith(".css")) {
              css.set(path, source);
              return { contents: "" };
            }
            if (path.endsWith(".vue")) {
              if (framework !== "vue3") throw Error("SFC needs Vue 3");
              const component = singleFile(source, path);
              css.set(path, component.css);
              return { contents: component.contents, loader: "ts" };
            }
            if (framework === "vue2" && /\.jsx?$/.test(path)) {
              const code = transformSync(source, {
                configFile: false,
                babelrc: false,
                plugins: [
                  resolve("@vue/babel-sugar-inject-h"),
                  resolve("@vue/babel-plugin-transform-vue-jsx"),
                ],
              })?.code;
              if (!code) throw Error("Invalid JSX");
              return { contents: code, loader: "js" };
            }
            return {
              contents: source,
              loader: path.endsWith(".tsx")
                ? "tsx"
                : path.endsWith(".jsx")
                  ? "jsx"
                  : /\.m?ts$/.test(path)
                    ? "ts"
                    : "js",
            };
          });
        },
      },
    ],
  });
  return {
    script: result.outputFiles[0].text,
    styles: [...css.values()].join("\n"),
    loaded: [...loaded],
  };
}
