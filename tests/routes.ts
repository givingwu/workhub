import { chromium } from "@playwright/test";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const dir = "outputs/routes/";
mkdirSync(dir, { recursive: true });
const port = String(27000 + Math.floor(Math.random() * 10000));
const origin = "http://127.0.0.1:" + port;
const server = spawn(
  process.execPath,
  ["apps/server/src/index.mts", "--demo"],
  {
    env: { ...process.env, PORT: port },
  },
);
const ready = once(server.stdout, "data");
const browser = await chromium.launch();
const slow = Promise.withResolvers<void>(),
  issue = Promise.withResolvers<void>(),
  code = Promise.withResolvers<void>();
try {
  await ready;
  const p = await browser.newPage({
    recordVideo: { dir, size: { width: 1440, height: 900 } },
    viewport: { width: 1440, height: 900 },
  });
  p.setDefaultTimeout(6000);
  const start = performance.now();
  const log: [number, string][] = [];
  function record(name: string) {
    log.push([Math.round(performance.now() - start), name]);
  }
  const calls: string[] = [],
    errors: (string | Error)[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (req) => {
    if (process.env.DEBUG_ROUTES) console.log(req.url());
    if (req.url().includes("/api/")) calls.push(req.url().split("/").at(-1)!);
  });
  await p.route("**/api/list", async (r) => {
    const repo = r.request().postDataJSON().repo;
    record("list " + repo);
    if (repo === "sample/infra") await slow.promise;
    await r.continue();
  });
  await p.goto(origin);
  await p.getByText("连接 GitHub").press("Enter");
  const title = "刷新后保留所选币种";
  const card = p.getByText(title, { exact: true });
  await card.waitFor();
  await p.locator("article").nth(9).waitFor();
  assert.equal(calls.filter((x) => x === "list").length, 4);
  assert.equal(await p.locator("article").count(), 10);
  record("10 cards visible with infra pending");
  await p.screenshot({ path: dir + "partial.png" });
  await p.waitForTimeout(500); // Hold this state for the acceptance video.
  slow.resolve();
  await p.locator("article").nth(11).waitFor();
  record("12 cards visible");
  await p.getByPlaceholder("搜索议题、编号或仓库").fill("刷新");
  await p.locator("article").nth(1).waitFor({ state: "detached" });
  const moduleRequest = p.waitForRequest(/\/assets\/issues._number-[^/]+\.js$/);
  await p.route(
    "**/assets/issues._number-*.js",
    async (r) => {
      record("detail module requested");
      await code.promise;
      await r.continue();
    },
    { times: 1 },
  );
  await p.route(
    "**/api/issue",
    async (r) => {
      record("issue data requested");
      await issue.promise;
      await r.continue();
    },
    { times: 1 },
  );
  const dataRequest = p.waitForRequest("**/api/issue");
  await card.hover();
  await Promise.all([moduleRequest, dataRequest]);
  assert.equal(await p.locator("article").count(), 1);
  assert.equal(
    calls.some((x) =>
      ["preview", "start", "approve", "reject", "stop"].includes(x),
    ),
    false,
  );
  record("click while both requests pending");
  await card.click();
  code.resolve();
  await p.getByText("正在加载议题详情…").waitFor({ state: "attached" });
  record("detail skeleton visible");
  await p.screenshot({ path: dir + "loading.png" });
  await p.waitForTimeout(500);
  issue.resolve();
  await p.getByRole("heading", { name: title }).waitFor();
  record("detail visible");
  assert.equal(calls.filter((x) => x === "issue").length, 1);
  assert.ok(p.url().includes("#/issues/248?"));
  await p.goBack();
  await card.waitFor();
  assert.equal(
    await p.getByPlaceholder("搜索议题、编号或仓库").inputValue(),
    "刷新",
  );
  await p.goForward();
  await p.getByRole("heading", { name: title }).waitFor();
  assert.equal(calls.filter((x) => x === "issue").length, 1);
  assert.equal(calls.filter((x) => x === "list").length, 4);
  record("back and forward reused the list and detail requests");
  const legacy = await browser.newPage();
  legacy.setDefaultTimeout(6000);
  await legacy.goto(
    origin + "/#/?repo=sample%2Fpayments-web&issue=248&tab=runs",
  );
  await legacy.getByText("Workflow Runs · 0").waitFor();
  assert.ok(legacy.url().includes("#/issues/248?"));
  await legacy.reload();
  await legacy.getByText("Workflow Runs · 0").waitFor();
  await legacy.goto(origin + "/#/unknown");
  await legacy.getByText("页面不存在").waitFor();
  await legacy.getByText("返回议题").click();
  await legacy.locator("article").nth(11).waitFor();
  record("legacy URL, reload, fallback and return passed");
  const refreshed = legacy.waitForRequest("**/api/list");
  await legacy.locator("footer").getByRole("button", { name: "刷新" }).click();
  await refreshed;
  record("manual refresh bypassed fresh cache");
  const hold = Promise.withResolvers<void>();
  await p.route(
    "**/api/issue",
    async (r) => {
      await hold.promise;
      await r.continue().catch(() => {});
    },
    { times: 1 },
  );
  const slowDetail = p.waitForRequest("**/api/issue");
  await p.goto(origin + "/#/issues/98?repo=sample%2Fcoral-api");
  await slowDetail;
  await p.getByText("Bots", { exact: true }).first().click();
  await p.getByRole("heading", { name: "Bots" }).waitFor();
  hold.resolve();
  await p.waitForTimeout(200);
  assert.ok(p.url().endsWith("#/bots"));
  assert.equal(await p.getByRole("heading", { name: "Bots" }).count(), 1);
  assert.equal(errors.length, 0);
  record("late response did not replace Bots");
  // A 200 with an invalid body must never enter Query's successful cache.
  const malformed = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  malformed.setDefaultTimeout(6000);
  malformed.on("pageerror", (e) => errors.push(e.message));
  await malformed.route(
    "**/api/issue",
    (r) =>
      r.fulfill({ json: { issue: { title: "INVALID_PAYLOAD" }, history: [] } }),
    { times: 1 },
  );
  await malformed.goto(origin + "/#/issues/248?repo=sample%2Fpayments-web");
  await malformed.getByText("无法加载议题详情").waitFor();
  assert.equal(await malformed.getByText("INVALID_PAYLOAD").count(), 0);
  await malformed.screenshot({ path: dir + "invalid.png" });
  await malformed.getByRole("button", { name: "重新加载" }).click();
  await malformed.getByRole("heading", { name: title }).waitFor();
  await malformed.screenshot({ path: dir + "recovered.png" });
  assert.equal(errors.length, 0);
  record("invalid HTTP 200 rejected and recovered on explicit retry");
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  phone.setDefaultTimeout(6000);
  const mutations: string[] = [];
  phone.on("request", (req) => {
    const endpoint = new URL(req.url()).pathname;
    if (["/api/preview", "/api/start", "/api/autostart"].includes(endpoint))
      mutations.push(endpoint);
  });
  await phone.goto(
    origin + "/#/issues/248?repo=sample%2Fpayments-web&from=*&start=1",
  );
  const launch = phone.getByRole("button", { name: "启动运行", exact: true });
  await launch.waitFor();
  assert.deepEqual(mutations, []);
  await launch.tap();
  await phone.waitForURL(/tab=map/);
  await phone.locator(".factory-room").waitFor();
  assert.deepEqual(mutations, ["/api/preview", "/api/start"]);
  assert.equal(await phone.locator("dialog[open]").count(), 0);
  assert.ok(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await phone
    .getByRole("button", { name: "返回", exact: true })
    .first()
    .click();
  await phone.locator("article").nth(11).waitFor();
  await phone.getByText("传统流程", { exact: true }).click();
  await phone.locator('.issue-lanes[data-traditional="true"]').waitFor();
  assert.equal(await phone.locator(".issue-lanes > .work-lane").count(), 5);
  await phone.getByLabel("预览状态").selectOption("3");
  await phone.getByText(/撤销预览/).click();
  await phone.close();
  record("one touch starts one run, returns to the board and previews a move");
  writeFileSync(dir + "requests.json", JSON.stringify(log, null, 2));
  console.log(log);
  const video = p.video();
  await p.close();
  await video!.saveAs(dir + "routes.webm");
  await video!.delete();
} finally {
  slow.resolve();
  code.resolve();
  issue.resolve();
  await browser.close();
  server.kill();
}
