import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const dir = "outputs/p1/",
  port = String(33000 + Math.floor(Math.random() * 5000)),
  origin = "http://127.0.0.1:" + port;
mkdirSync(dir, { recursive: true });
const server = spawn(
  process.execPath,
  ["apps/server/src/index.mts", "--demo"],
  {
    env: { ...process.env, PORT: port },
  },
);
await once(server.stdout, "data");
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  p.setDefaultTimeout(6000);
  const shot = (name: string) => p.screenshot({ path: dir + name + ".png" });
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const errors: (string | Error)[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const hold = async (action: string) => {
    const gate = Promise.withResolvers<void>();
    await p.route(
      "**/api/" + action,
      async (r) => {
        await gate.promise;
        await r.fallback();
      },
      { times: 1 },
    );
    return () => gate.resolve();
  };
  const fail = async (action: string) =>
    p.route("**/api/" + action, (r) => r.abort(), { times: 1 });
  const scripts = Promise.withResolvers<void>();
  await p.route(
    "**/assets/index-*.js",
    async (route) => {
      await scripts.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await p.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
  const loading = p.goto(origin);
  const splash = p.locator("#boot");
  await splash.waitFor();
  const animation = () =>
    splash.evaluate((el) => getComputedStyle(el, "::after").animationName);
  assert.equal(await animation(), "workhub-load");
  assert.ok(
    await splash.locator("img").evaluate(async (img) => {
      if (!(img instanceof HTMLImageElement)) return false;
      await img.decode();
      return img.currentSrc.endsWith("/favicon-dark.svg");
    }),
  );
  await shot("static-dark");
  await p.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  assert.equal(await animation(), "none");
  const boot = await hold("session");
  scripts.resolve();
  await loading;
  await splash.waitFor({ state: "detached" });
  const icon = (mode: string) =>
    p
      .locator('link[rel="icon"][href="/favicon-' + mode + '.svg"]')
      .waitFor({ state: "attached" });
  await icon("dark");
  await p.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  await icon("light");
  await p.locator("[data-skeleton=board]").waitFor();
  await shot("boot");
  boot();
  const theme = p.getByRole("button", { name: "切换主题" });
  await theme.click();
  await icon("dark");
  await theme.click();
  await icon("light");
  await fail("projects");
  await button("连接 GitHub").click();
  await p.getByRole("alert").filter({ hasText: "无法加载项目" }).waitFor();
  await shot("projects-error");
  const list = await hold("list");
  await button("重试").click();
  await p.locator("article").first().waitFor();
  list();
  await p.locator("article").nth(11).waitFor();
  await p.goto(origin + "/#/?repo=sample%2Fpayments-web");
  await p.getByText("刷新后保留所选币种", { exact: true }).waitFor();
  const card = p.getByText("刷新后保留所选币种", { exact: true });
  const initialTop = (await card.boundingBox())?.y;
  const releaseList = await hold("list");
  const listRequest = p.waitForRequest("**/api/list");
  const projects: string[] = [];
  p.on("request", (req) => {
    if (req.url().endsWith("/api/projects")) projects.push(req.url());
  });
  await button("刷新").click();
  await listRequest;
  await p.locator("footer button:disabled").waitFor();
  assert.equal((await card.boundingBox())?.y, initialTop);
  assert.equal(
    await p.locator("main [data-skeleton],main [role=status]").count(),
    0,
  );
  assert.equal(projects.length, 0);
  releaseList();
  await p.locator("footer button:enabled").waitFor();
  await fail("list");
  await button("刷新").click();
  await p.getByRole("alert").filter({ hasText: "保留上次结果" }).waitFor();
  await shot("refresh");
  await button("重试").click();
  await p.getByRole("alert").waitFor({ state: "detached" });
  const longLabel = "NeedsReviewLongLabel".repeat(3);
  await p.route(
    "**/api/list",
    async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.issues[0].labels = ["bug", "UI", "P1", longLabel].map((name) => ({
        name,
        color: "#0579ce",
      }));
      await route.fulfill({ response, json: data });
    },
    { times: 1 },
  );
  await button("刷新").click();
  await p.setViewportSize({ width: 390, height: 844 });
  const label = p.getByText(longLabel, { exact: true });
  await label.waitFor();
  await label.scrollIntoViewIfNeeded();
  assert.ok(
    await label.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const position = await label.boundingBox();
  assert.ok(position);
  await p.mouse.click(position.x + 8, position.y + 5);
  await p.waitForURL("**/#/issues/**");
  await p.setViewportSize({ width: 1280, height: 900 });
  const pend = await hold("list");
  await p.goto(origin + "/#/?repo=sample%2Fpayments-web&all=1");
  await p.locator("[data-skeleton=board]").waitFor();
  await shot("board");
  pend();
  await p.getByText("刷新后保留所选币种", { exact: true }).waitFor();
  await shot("loaded");
  await p.route("**/api/issue", (r) => r.abort());
  await p.goto(origin + "/#/issues/248?repo=sample%2Fpayments-web");
  await button("重新加载").waitFor();
  await shot("issue-error");
  await p.unroute("**/api/issue");
  await button("重新加载").click();
  await p.getByRole("heading", { name: "刷新后保留所选币种" }).waitFor();
  await p.goto("about:blank");
  await fail("capabilities");
  await p.goto(origin + "/#/issues/248?repo=sample%2Fpayments-web&start=1");
  await p
    .locator("[data-launch] summary")
    .filter({ hasText: "FlowAgent" })
    .click();
  await p.locator("[data-launch] [role=alert]").waitFor();
  await shot("drawer-error");
  const cap = await hold("capabilities");
  await button("重试").click();
  await p.locator("[data-launch] [data-skeleton=panel]").waitFor();
  await shot("drawer");
  cap();
  await p
    .locator("[data-launch]")
    .getByText("Research Bot", { exact: true })
    .waitFor();
  await p.keyboard.press("Escape");
  await p.locator("dialog").waitFor({ state: "hidden" });
  await fail("states");
  await p.reload();
  await p.getByRole("alert").filter({ hasText: "无法刷新运行状态" }).waitFor();
  await button("重试").click();
  await p.getByRole("alert").waitFor({ state: "detached" });
  // Prefetch a repository absent from the active detail route, then reuse it.
  const requests: string[] = [];
  p.on("request", (req) => {
    if (req.url().endsWith("/api/list")) requests.push(req.postDataJSON().repo);
  });
  const project = p.getByTitle("sample/coral-api", { exact: true });
  const response = p.waitForResponse(
    (r) =>
      r.url().endsWith("/api/list") &&
      r.request().postDataJSON().repo === "sample/coral-api",
  );
  await project.focus();
  await response;
  await project.click();
  await p.locator("article").first().waitFor();
  assert.equal(requests.filter((r) => r === "sample/coral-api").length, 1);
  console.log(
    "repository keyboard intent → navigation shared one list request",
  );
  // Simulate a second client updating the demo approval without navigating.
  const session = await p.evaluate(async () =>
    (
      await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).json(),
  );
  assert.equal(session.demo, true);
  const demoPost = (action: string, data = {}) =>
    p.evaluate(
      async ({ owner, action, data }) => {
        const response = await fetch("/api/" + action, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ owner, ...data }),
        });
        if (!response.ok) throw Error("Demo request failed: " + action);
        return response.json();
      },
      { owner: session.owner, action, data },
    );
  type State =
    import("../packages/contracts/src/api/api.mts").Output<"states">[number];
  const states: State[] = await demoPost("states");
  const run = states.find((s) => s.number === 236);
  const seen = states.find((s) => s.number === 36);
  assert.ok(run && seen);
  const ref = ({ repo, number, id }: State) => ({
    repo,
    number,
    id,
    revision: 0,
  });
  let revision = 0;
  await p.route("**/api/issue", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const approval = json.history.find((r: { id: string }) => r.id === run.id);
    if (approval) {
      approval.revision = revision;
      if (revision === 2) {
        approval.pending.digest = "next-approval";
        approval.pending.patch = approval.pending.patch.replace(
          "chargeOnce(order)",
          "chargeOnce(currentOrder)",
        );
      }
    }
    await route.fulfill({ response, json });
  });
  await p.goto(
    origin + "/#/issues/236?repo=sample%2Fpayments-web&tab=runs&run=" + run.id,
  );
  const reason = p.getByPlaceholder("拒绝原因（可选）");
  const viewed = p.locator("[data-file]").first().getByRole("checkbox");
  await reason.fill("仅对应第一次审批");
  await viewed.check();
  for (revision of [1, 2, 3]) {
    await demoPost("seen", ref(seen));
    await p
      .getByText("rev " + revision + " ·", { exact: false })
      .first()
      .waitFor();
    await p
      .locator("[data-file]")
      .first()
      .locator('input[type="checkbox"]:enabled')
      .waitFor();
    assert.equal(
      await reason.inputValue(),
      revision === 1 ? "仅对应第一次审批" : "",
    );
    assert.equal(await viewed.isChecked(), revision !== 2);
    if (revision <= 2) await shot("approval-" + revision);
  }
  await p.unroute("**/api/issue");
  console.log("Approval comment and Diff marks follow the operation and patch");
  await p.route(
    "**/api/states",
    (route) => route.fulfill({ status: 400, json: { error: "AUTH" } }),
    { times: 1 },
  );
  await demoPost("seen", ref(seen));
  await button("连接 GitHub").waitFor();
  assert.equal(await reason.count(), 0);
  await shot("session-expired");
  await button("重试").click();
  await reason.waitFor();
  assert.equal(await reason.inputValue(), "");
  for (const active of states.filter((s) =>
    ["approval", "running"].includes(s.status),
  ))
    await demoPost("stop", ref(active));
  await button("切换账号").click();
  await button("打开其他工作区").click();
  await button("连接 GitLab").waitFor();
  const lists: string[] = [];
  p.on("request", (req) => {
    if (req.url().endsWith("/api/list")) lists.push(req.postDataJSON().owner);
  });
  const releaseProjects = await hold("projects");
  const firstProjects = p.waitForRequest("**/api/projects");
  await button("连接 GitLab").click();
  const nextOwner = (await firstProjects).postDataJSON().owner;
  assert.notEqual(nextOwner, session.owner);
  assert.equal(await p.locator("article").count(), 0);
  const projectRows = p.locator("aside [data-skeleton=sidebar]");
  await projectRows.waitFor();
  assert.equal(await projectRows.locator(":scope > div").count(), 4);
  releaseProjects();
  await projectRows.waitFor({ state: "detached" });
  await p.locator("article").nth(11).waitFor();
  assert.deepEqual(lists, Array(4).fill(nextOwner));
  await p.getByRole("link", { name: "在 GitLab 新建", exact: false }).waitFor();
  await shot("gitlab-board");
  await p.clock.install();
  const slowMessage = p.getByText("加载时间比平时长", { exact: false });
  const releaseDetail = await hold("issue");
  await p.goto(origin + "/#/issues/248?repo=sample%2Fpayments-web");
  await p.getByText("正在加载议题详情…").waitFor({ state: "attached" });
  await p.clock.fastForward(6100);
  await slowMessage.waitFor();
  await shot("slow-detail");
  releaseDetail();
  await p.getByRole("heading", { name: "刷新后保留所选币种" }).waitFor();
  await p
    .locator('a[href^="https://gitlab.com/sample/payments-web/"]')
    .first()
    .waitFor();
  await p.route(
    "**/api/issue",
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.issue.body =
        "![proof](/uploads/abc/shot.png)\n\n![bad](javascript:alert(1))";
      await route.fulfill({ response, json });
    },
    { times: 1 },
  );
  const imageUrl = "https://gitlab.com/sample/coral-api/uploads/abc/shot.png";
  const imageGate = Promise.withResolvers<void>();
  let imageRequests = 0;
  await p.route(imageUrl, async (route) => {
    assert.equal(route.request().headers().referer, undefined);
    if (++imageRequests === 1) {
      await imageGate.promise;
      await route.abort();
    } else
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="100"><rect width="1800" height="100" fill="green"/></svg>',
      });
  });
  const releaseNext = await hold("issue");
  await p.goto(origin + "/#/issues/98?repo=sample%2Fcoral-api");
  await p.getByText("正在加载议题详情…").waitFor({ state: "attached" });
  assert.equal(await slowMessage.count(), 0);
  releaseNext();
  await p.getByRole("heading", { name: "为退款请求添加幂等键" }).waitFor();
  await p.getByRole("status", { name: "图片加载中" }).waitFor();
  imageGate.resolve();
  const alert = p.getByRole("alert").filter({ hasText: "图片加载失败" });
  await alert.waitFor();
  assert.equal(await alert.getByRole("link").getAttribute("href"), imageUrl);
  await alert.getByRole("button", { name: "重试" }).click();
  await p.locator("span[aria-busy=false] > img[alt=proof]").waitFor();
  assert.equal(await p.locator("img[alt=bad]").count(), 0);
  assert.equal(imageRequests, 2);
  await button("查看源码").click();
  await p.getByText("![proof]", { exact: false }).first().waitFor();
  await button("预览").click();
  await p.getByRole("img", { name: "proof" }).waitFor();
  console.log("Slow detail timer resets when the issue changes");
  console.log("Session expiry, retry and account isolation passed");
  assert.deepEqual(errors, []);
  console.log(
    "session, projects, list, board, cached refresh, issue, capabilities, states and recovery passed",
  );
} finally {
  await browser.close();
  server.kill();
}
