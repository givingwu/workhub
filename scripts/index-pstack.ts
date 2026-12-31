import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const revision = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(revision))
  throw Error("Pass the cursor/plugins commit SHA");
const root = fileURLToPath(new URL("../vendor/pstack/", import.meta.url));
const { version } = JSON.parse(
  readFileSync(join(root, ".cursor-plugin/plugin.json"), "utf8"),
);
const files: Record<string, string> = {};
for (const relative of readdirSync(root, {
  recursive: true,
  encoding: "utf8",
}).sort()) {
  if (!relative.endsWith(".md")) continue;
  files[relative.replaceAll("\\", "/")] = createHash("sha256")
    .update(readFileSync(join(root, relative)))
    .digest("hex");
}
writeFileSync(
  join(root, "../pstack.lock.json"),
  JSON.stringify({ revision, version, files }, null, 2) + "\n",
);
