import { createServer } from "vite";
import {
  copyFile,
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import config from "../apps/web/vite.config.ts";

// Exercise the Vite plugin in a disposable project. No generated paths are checked in.

const root = await mkdtemp(join(tmpdir(), "workhub-router-"));
const page = join(root, "src/routes/check.$id.tsx");
const component = (path: string) =>
  'import {createFileRoute} from "@tanstack/react-router"; export const Route=createFileRoute("' +
  path +
  '")({})';
async function verify(present: boolean) {
  for (let i = 0; i < 100; i++) {
    const content = await readFile(
      join(root, "src/routeTree.gen.ts"),
      "utf8",
    ).catch(() => "");
    if (content.includes('"/"') && content.includes('"/check/$id"') === present)
      return;
    await delay(50);
  }
  throw Error(
    `Route /check/$id did not ${present ? "appear" : "disappear"} in the generated tree`,
  );
}
let vite;
try {
  await copyFile(
    new URL("../apps/web/tsr.config.json", import.meta.url),
    join(root, "tsr.config.json"),
  );
  await mkdir(join(root, "src/routes"), { recursive: true });
  await writeFile(join(root, "src/routes/index.tsx"), component("/"));
  await writeFile(
    join(root, "src/routes/__root.tsx"),
    'import {createRootRoute} from "@tanstack/react-router";export const Route=createRootRoute({})',
  );
  vite = await createServer({
    root,
    configFile: false,
    plugins: config.plugins,
    server: {
      host: "127.0.0.1",
      port: 0,
      watch: { usePolling: true, interval: 50 },
    },
    optimizeDeps: { noDiscovery: true },
  });
  await vite.listen();
  // The initial tree is generated before the watcher finishes scanning on Linux.
  const routes = vite.config.root + "/src/routes";
  for (
    let i = 0;
    !vite.watcher.getWatched()[routes]?.includes("index.tsx");
    i++
  ) {
    if (i === 100)
      throw Error("Vite did not start watching the routes directory");
    await delay(50);
  }
  await verify(false);
  await writeFile(page, component("/check/$id"));
  await verify(true);
  await delay(350);
  await rm(page);
  await verify(false);
  console.log("Vite initial generation, route addition and deletion passed");
} finally {
  await vite?.close();
  await rm(root, { recursive: true, force: true });
}
