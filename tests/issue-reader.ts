import { chromium } from "@playwright/test";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const dir = "outputs/issue-reader/";
mkdirSync(dir, { recursive: true });
const port = String(30000 + Math.floor(Math.random() * 10000)),
  origin = "http://127.0.0.1:" + port;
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
  const p = await browser.newPage({ viewport: { width: 1400, height: 960 } });
  p.setDefaultTimeout(9000);
  const errors: (string | Error)[] = [],
    pages: number[] = [];
  let malformed = false;
  let failNext = true;
  p.on("pageerror", (e) => errors.push(e.message));
  const snap = (name: string) => p.screenshot({ path: dir + name + ".png" });
  const md = [
    "<!-- automation: fixture -->",
    "",
    "# 结算页币种显示",
    "",
    "## 验收标准",
    "",
    "- [x] 保留用户选择",
    "- [ ] 刷新后仍显示 **当前币种**",
    "",
    "| 场景 | 预期 |",
    "| --- | --- |",
    "| 重新进入 | 恢复上次选择 |",
    "",
    "```mermaid",
    "flowchart LR",
    " A[选择币种] --> B[保存] --> C[刷新页面]",
    "```",
    "",
    "[文档](https://example.com/) · `settings.ts`",
    "",
    "<script>alert(1)</script>",
  ].join("\n");
  await p.route("**/api/projects", async (r) => {
    const page = r.request().postDataJSON().page;
    pages.push(page);
    if (page === 3 && failNext) {
      failNext = false;
      return r.abort();
    }
    await r.fulfill({
      json: Array.from(
        { length: page === 3 ? 3 : 20 },
        (_, i) => "sample/project-" + (20 * (page - 1) + i + 1),
      ),
    });
  });
  await p.route("**/api/issue", async (r) => {
    const res = await r.fetch(),
      data = await res.json();
    data.issue.body = malformed
      ? md.replace("flowchart LR", "definitely-not-a-diagram")
      : md;
    await r.fulfill({ json: data });
  });
  await p.goto(origin + "/#/issues/248?repo=sample%2Fpayments-web");
  await p.getByText("连接 GitHub", { exact: true }).click();
  await p.getByRole("heading", { name: "议题原文" }).waitFor();
  const project = (i: number) =>
    p.getByTitle("sample/project-" + i, { exact: true });
  await project(20).waitFor();
  await project(20).scrollIntoViewIfNeeded();
  if (process.argv.includes("--baseline")) {
    await snap("before");
    console.log("baseline", pages, errors);
  } else {
    await project(40).waitFor();
    assert.deepEqual(pages, [1, 2]);
    const diagram = p
      .frameLocator('iframe[title="Mermaid 图表"]')
      .locator("svg");
    await diagram.waitFor();
    assert.equal(await p.locator("table").count(), 1);
    assert.equal(await p.locator("input[type=checkbox]:checked").count(), 1);
    assert.ok(
      !(await p.locator("body").innerText()).includes("automation: fixture"),
    );
    await snap("after");
    const sidebar = p.locator("aside");
    assert.equal(
      await sidebar.getByText("更多项目", { exact: true }).count(),
      0,
    );
    await project(1).scrollIntoViewIfNeeded();
    await p.setViewportSize({ width: 1400, height: 2200 });
    await p.getByRole("alert").filter({ hasText: "无法加载项目" }).waitFor();
    await snap("error");
    await p
      .locator("aside")
      .getByRole("button", { name: "重试", exact: true })
      .click();
    await project(43).waitFor();
    await p.setViewportSize({ width: 1400, height: 2400 });
    await snap("last-page");
    await p.setViewportSize({ width: 1400, height: 960 });
    assert.deepEqual(pages, [1, 2, 3, 3]);
    assert.equal(await p.getByText("更多项目", { exact: true }).count(), 0);
    await p.getByText("查看源码", { exact: true }).click();
    assert.match(
      await p.locator("pre").first().innerText(),
      /automation: fixture/,
    );
    await p.getByText("预览", { exact: true }).click();
    await diagram.waitFor();
    await p.getByLabel("切换主题").click();
    await diagram.waitFor();
    await snap("dark");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.getByText("验收标准", { exact: true }).scrollIntoViewIfNeeded();
    await snap("mobile");
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    malformed = true;
    await p.reload();
    await p.getByText(/Mermaid 图表无法渲染/).waitFor();
    await snap("fallback");
    assert.equal(await p.locator("table").count(), 1);
    assert.deepEqual(errors, []);
    console.log("passed", pages);
  }
} finally {
  await browser.close();
  server.kill();
}
