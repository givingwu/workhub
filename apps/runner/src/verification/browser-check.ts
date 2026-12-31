import { browserPreview } from "./browser-preview.ts";
import type { BrowserAction } from "@workhub/agent/bots";
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { cp, lstat, mkdtemp, rm, symlink, readFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import assert from "node:assert/strict";

// Run only for a locally trusted project, after the operator confirms the frozen scenario.

const {
  root,
  launch,
  actions,
}: { root: string; launch: string; actions: BrowserAction[] } = JSON.parse(
  process.argv[2],
);
const vue = launch === "@vue/cli-service/bin/vue-cli-service.js";
assert.ok(vue || launch === "vite/bin/vite.js");
const dir = await mkdtemp(join(tmpdir(), "workhub-browser-"));
let app,
  browser,
  page,
  failed = false,
  step = 0;
const errors: string[] = [];
try {
  await cp(process.cwd(), dir, {
    recursive: true,
    filter: async (path) => {
      if (
        [".git", "node_modules", "dist"].includes(basename(path)) ||
        basename(path).startsWith(".env")
      )
        return false;
      return !(await lstat(path)).isSymbolicLink();
    },
  });
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  assert.equal(
    vue ? pkg.scripts?.serve : pkg.scripts?.dev,
    vue ? "vue-cli-service serve" : "vite",
  );
  await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise((resolve) => socket.close(resolve));
  const url = "http://127.0.0.1:" + port;
  app = spawn(
    process.execPath,
    [
      join(root, "node_modules", launch),
      ...(vue ? ["serve"] : ["--strictPort"]),
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        CI: "1",
        BROWSER: "none",
        ...(vue ? { NODE_OPTIONS: "--openssl-legacy-provider" } : {}),
      },
      stdio: "ignore",
    },
  );
  for (let i = 0; i < 180; i++) {
    if (app.exitCode !== null) throw Error("Startup failed");
    if (
      await fetch(url, { signal: AbortSignal.timeout(800), redirect: "error" })
        .then(async (res) => {
          await res.body?.cancel();
          return res.ok;
        })
        .catch(() => false)
    )
      break;
    await sleep(250);
  }
  browser = await chromium.launch();
  page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === url
      ? route.continue()
      : route.abort(),
  );
  page.on("pageerror", () => errors.push("pageerror"));
  page.on("response", (res) => {
    if (res.status() >= 400 && res.url().startsWith(url + "/"))
      errors.push("HTTP " + res.status());
  });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });
  const preview = browserPreview(page);
  await preview.start();
  for (const a of actions) {
    step++;
    if (a.click) {
      const target = page.getByText(a.click, { exact: true });
      await preview.aim(target, step);
      await target.click();
    }
    if (a.visible)
      await page
        .getByText(a.visible, { exact: true })
        .waitFor({ state: "visible" });
    if (a.first) {
      const cell = page.locator(a.first.selector).first();
      await cell.waitFor({ state: "visible" });
      await page.waitForFunction(
        ({ selector, equals }) =>
          document.querySelector<HTMLElement>(selector)?.innerText.trim() ===
          equals,
        a.first,
      );
    }
    await preview.checkpoint(step, !!a.click);
    console.log("Browser step " + step + " passed");
  }
  preview.stop();
  assert.equal(errors.length, 0);
} catch (e) {
  failed = true;
  console.error(
    "Browser step " +
      step +
      " failed · " +
      (e instanceof Error ? e.name : "Error") +
      " · " +
      (errors.slice(0, 5).join(", ") || "Check startup and expected UI"),
  );
} finally {
  try {
    if (page)
      console.log(
        "WORKHUB_SCREENSHOT=" +
          (
            await page.screenshot({
              animations: "disabled",
              mask: [page.locator("input[type=password]")],
            })
          ).toString("base64"),
      );
  } finally {
    await browser?.close().catch(() => {});
    if (app && app.exitCode === null) {
      app.kill();
      await Promise.race([once(app, "exit"), sleep(1500)]);
      if (app.exitCode === null) app.kill("SIGKILL");
    }
    await rm(dir, { recursive: true, force: true });
  }
}
if (failed) process.exitCode = 1;
