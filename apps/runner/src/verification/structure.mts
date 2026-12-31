import { parseSync, traverse } from "@babel/core";
import { z } from "zod";
import { readSource, sourcePath } from "./regression.mts";

export const extraction = z
  .object({
    path: sourcePath,
    helper: z.string().regex(/^[A-Za-z_$][\w$]{0,95}$/),
  })
  .strict();

export function hasCalledHelper(source: string, name: string) {
  const ast = parseSync(source, {
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["typescript", "jsx"] },
  });
  if (!ast) throw Error("Unable to parse refactoring target");
  let found = false;
  traverse(ast, {
    CallExpression(path) {
      const target = path.node.callee;
      if (target.type !== "Identifier" || target.name !== name) return;
      const binding = path.scope.getBinding(name)?.path;
      if (!binding || path.findParent((parent) => parent === binding)) return;
      if (
        binding.isFunctionDeclaration() ||
        (binding.isVariableDeclarator() &&
          (binding.node.init?.type === "ArrowFunctionExpression" ||
            binding.node.init?.type === "FunctionExpression"))
      )
        found = true;
    },
  });
  return found;
}

if (import.meta.main) {
  const { path, helper } = extraction.parse(JSON.parse(process.argv[2]));
  const source = readSource(path);
  if (!source) throw Error("Missing source");
  const passed = hasCalledHelper(source, helper);
  console.log(JSON.stringify({ passed, path, helper }));
  if (!passed) process.exitCode = 1;
}
