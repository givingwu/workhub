// Node-only resource contract shared by discovery and the isolated skill reader.
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { digest } from "../digest.mts";

const root = fileURLToPath(
  new URL("../../../../vendor/pstack/", import.meta.url),
);
const lock: {
  revision: string;
  version: string;
  files: Record<string, string>;
} = JSON.parse(readFileSync(join(root, "../pstack.lock.json"), "utf8"));
export const pstackVersion = lock.version;
export const pstackDigest = digest(lock);
export const pstackPaths = Object.keys(lock.files);
export const pstackNames = pstackPaths.flatMap(
  (path) => path.match(/^skills\/([\w-]+)\/SKILL\.md$/)?.slice(1) ?? [],
);
export function readPstack(path: string) {
  if (
    !Object.hasOwn(lock.files, path) ||
    !path.endsWith(".md") ||
    path
      .split("/")
      .some((p) => !p || p === "." || p === ".." || p.includes("\\"))
  )
    throw Error("Unknown pstack document");
  const filename = join(root, path);
  const stat = lstatSync(filename);
  if (
    !stat.isFile() ||
    stat.size > 60000 ||
    realpathSync(filename) !== filename
  )
    throw Error("Invalid pstack document");
  const source = readFileSync(filename, "utf8");
  if (digest(source) !== lock.files[path])
    throw Error("pstack document changed");
  // Upstream uses a literal placeholder in this HTTP example. Do not weaken
  // credential screening for any local skill or expose an authorization header.
  return path === "skills/make-bot-ui/SKILL.md"
    ? source.replace(
        "Authorization: Bearer <key>",
        "Use the configured sender key for HTTP authentication",
      )
    : source;
}
