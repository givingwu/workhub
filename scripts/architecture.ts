import { parse } from "@babel/parser";
import { traverseFast } from "@babel/types";
import { existsSync, readFileSync, globSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

type Graph = Map<string, Set<string>>;
const dependencies: Record<string, string[]> = {
  web: ["contracts", "server"],
  server: ["contracts", "runner", "providers", "agent"],
  runner: ["contracts", "agent", "providers", "database", "runtime"],
  contracts: [],
  agent: ["contracts"],
  providers: ["contracts"],
  database: ["contracts"],
  runtime: ["contracts"],
};
type Manifest = {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  exports?: Record<string, string | { types: string }>;
};
function assertAcyclic(graph: Graph) {
  const done = new Set<string>(),
    stack = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    if (stack.has(id))
      throw Error("Circular dependency: " + [...stack, id].join(" → "));
    stack.add(id);
    for (const next of graph.get(id) ?? []) visit(next);
    stack.delete(id);
    done.add(id);
  }
  for (const id of graph.keys()) visit(id);
}
function sources(file: string) {
  const tree = parse(readFileSync(file, "utf8"), {
    sourceType: "module",
    createImportExpressions: true,
    plugins: file.endsWith(".tsx") ? ["typescript", "jsx"] : ["typescript"],
  });
  const edges: { name: string; typeOnly: boolean; lazy: boolean }[] = [];
  traverseFast(tree, (node) => {
    if (node.type === "ImportDeclaration") {
      edges.push({
        name: node.source.value,
        typeOnly: node.importKind === "type",
        lazy: false,
      });
    } else if (
      (node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration") &&
      node.source
    ) {
      edges.push({
        name: node.source.value,
        typeOnly: node.exportKind === "type",
        lazy: false,
      });
    } else if (node.type === "TSImportType") {
      edges.push({ name: node.argument.value, typeOnly: true, lazy: false });
    } else if (
      node.type === "ImportExpression" &&
      node.source.type === "StringLiteral"
    ) {
      edges.push({ name: node.source.value, typeOnly: false, lazy: true });
    }
  });
  return edges;
}
export function checkArchitecture(root: string) {
  if (!existsSync(join(root, "apps")) && !existsSync(join(root, "packages")))
    throw Error("No workspace root");
  const graph: Graph = new Map(),
    modules: Graph = new Map();
  const packages = new Map<string, { dir: string; manifest: Manifest }>();
  for (const path of globSync(
    ["apps/*/package.json", "packages/*/package.json"],
    { cwd: root },
  )) {
    const manifest: Manifest = JSON.parse(
      readFileSync(join(root, path), "utf8"),
    );
    const dir = dirname(path),
      id = dir.split(sep)[1];
    if (
      manifest.name !== "@workhub/" + id ||
      !Object.hasOwn(dependencies, id) ||
      packages.has(id)
    )
      throw Error("Unexpected workspace: " + path);
    packages.set(id, { dir, manifest });
    const refs = Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    })
      .filter((key) => key.startsWith("@workhub/"))
      .map((key) => key.slice(9));
    graph.set(id, new Set(refs));
    for (const [key, value] of Object.entries(manifest.exports ?? {})) {
      const target = typeof value === "string" ? value : value.types;
      if (
        key.includes("*") ||
        !target ||
        target.includes("*") ||
        !target?.startsWith("./src/") ||
        target.includes("..") ||
        !existsSync(join(root, dir, target))
      )
        throw Error("Invalid public export: " + path + " " + key);
    }
  }
  assertAcyclic(graph);
  for (const [id, { dir }] of packages) {
    for (const dep of graph.get(id)!)
      if (!packages.has(dep) || !dependencies[id].includes(dep))
        throw Error("Forbidden dependency: " + id + " → " + dep);
    const src = resolve(root, dir, "src");
    if (!existsSync(src)) throw Error("Missing source directory: " + src);
    for (const path of globSync("**/*.{ts,tsx,mts}", { cwd: src })) {
      const file = join(src, path),
        label = relative(root, file);
      const imports = new Set<string>();
      modules.set(label, imports);
      for (const { name, typeOnly, lazy } of sources(file)) {
        const fail = (reason: string) => {
          throw Error(label + ": " + reason + " " + name);
        };
        if (name.startsWith("@workhub/")) {
          const [, dep, ...rest] = name.split("/");
          if (
            id === "web" &&
            dep === "server" &&
            name !== "@workhub/server/api"
          )
            fail("Private import");
          if (!graph.get(id)?.has(dep)) fail("Undeclared dependency");
          const key = rest.length ? "./" + rest.join("/") : ".";
          const entry = packages.get(dep)?.manifest.exports?.[key];
          if (!entry) fail("Private import");
          if (
            !typeOnly &&
            (typeof entry !== "string" || (id === "web" && dep === "server"))
          )
            fail("Type-only import required");
        } else if (name.startsWith(".") || name.startsWith("@/")) {
          const target = name.startsWith("@/")
            ? resolve(root, "apps/web/src", name.slice(2))
            : resolve(dirname(file), name);
          if (!target.startsWith(src + sep))
            fail("Use public workspace exports for");
          if (typeOnly || lazy) continue;
          const resolved = [
            "",
            ".ts",
            ".tsx",
            ".mts",
            "/index.ts",
            "/index.tsx",
            "/index.mts",
          ]
            .map((s) => relative(root, target + s))
            .find((p) => /\.m?tsx?$/.test(p) && existsSync(join(root, p)));
          if (resolved) imports.add(resolved);
        }
      }
    }
  }
  assertAcyclic(modules);
  return { workspaces: packages.size, modules: modules.size };
}
