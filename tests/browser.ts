import { verifyMonitorPipe, verifyPreviewMask } from "./monitor-browser.ts";
import { verifyFactory } from "./factory.ts";
import { verifyBrowserPlans } from "./component-browser.ts";
import { verifyDraftPreview } from "./draft-preview.ts";
import { verifyDeliveryStates } from "./delivery-browser.ts";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";

declare global {
  interface Window {
    runUpdates: number;
    reportScript?: boolean;
  }
}

const out = "outputs/acceptance/";
mkdirSync(out, { recursive: true });

const port = String(15000 + Math.floor(Math.random() * 10000));
const server = spawn(
  process.execPath,
  ["apps/server/src/index.mts", "--demo"],
  {
    env: { ...process.env, PORT: port },
  },
);
await once(server.stdout, "data");
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
p.setDefaultTimeout(8500);
const errors: (string | Error)[] = [];
let streams = 0,
  previews = 0;
p.on("request", (req) => {
  if (req.url().endsWith("/api/preview")) previews++;
});
p.on("response", (res) => {
  if (res.url().endsWith("/api/events") && res.status() === 200) streams++;
  if (
    res.status() >= 400 &&
    !res.url().endsWith("/api/preview") &&
    !res.url().endsWith("/api/autostart")
  )
    errors.push(res.url());
});
await p.addInitScript(() => {
  window.runUpdates = 0;
  window.addEventListener("workhub:run", () => window.runUpdates++);
  document.addEventListener("securitypolicyviolation", (e) =>
    console.error("CSP " + e.violatedDirective),
  );
});
p.on("pageerror", (e) => {
  console.log(e);
  errors.push(e);
});
p.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("400 (Bad Request)"))
    errors.push(m.text());
});
const shot = async (name: string) => {
  await p.waitForTimeout(250);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await p.screenshot({ path: out + name + ".png" });
};
const click = (name: string) =>
  p.getByText(name, { exact: true }).filter({ visible: true }).first().click();
try {
  await p.goto("http://127.0.0.1:" + port);
  await p.waitForTimeout(400);
  if (await p.getByText("连接 GitHub").count()) {
    await shot("demo");
    await click("连接 GitHub");
  }
  await p.locator("article").nth(11).waitFor();
  await shot("board");
  await verifyFactory(p);
  await click("刷新后保留所选币种");
  await shot("issue");
  assert.equal(await p.locator("dialog").count(), 0);
  await click("编辑验收条件 · 3");
  await shot("start");
  await p
    .locator("[data-launch] summary")
    .filter({ hasText: "FlowAgent" })
    .click();
  await p.getByText("可用角色 3/3", { exact: false }).waitFor();
  await shot("capabilities");
  await p
    .locator("[data-launch] summary")
    .filter({ hasText: "FlowAgent" })
    .click();
  await click("补充说明（可选）");
  const notes = p.getByPlaceholder("补充目标、约束或注意事项…");
  const launch = p.locator("[data-launch]");
  const criterion = (index: number) =>
    launch.getByLabel("验收条件 " + index, { exact: true });
  const startButton = launch.getByRole("button", { name: "启动运行" });
  await click("添加条件");
  assert.ok(await startButton.isDisabled());
  await criterion(4).fill("保留自定义条件");
  await criterion(4).press("Enter");
  assert.ok(await criterion(5).evaluate((el) => el === document.activeElement));
  await launch.getByLabel("删除条件 5").click();
  await launch.getByLabel("删除条件 4").click();
  assert.equal(await criterion(3).inputValue(), "购物车商品与数量保持不变");
  assert.equal(await launch.locator("select").count(), 0);
  await notes.fill("保留本次说明");
  await p.route(
    "**/api/preview",
    (r) => r.fulfill({ json: { error: "CODEX_LOGIN" }, status: 400 }),
    { times: 1 },
  );
  await click("启动运行");
  await p.getByRole("alert").filter({ hasText: "codex login" }).waitFor();
  assert.equal(await notes.inputValue(), "保留本次说明");
  await shot("login-required");
  assert.equal(previews, 1, "preview error must not replay a mutation");
  const updates = await p.evaluate(() => window.runUpdates);
  await startButton.press("Enter");
  await p.waitForURL(/tab=map/);
  await p.locator(".factory-room").waitFor();
  await shot("direct-map");
  assert.equal(previews, 2);
  await p.getByRole("button", { name: "查看决策" }).click();
  await p.getByText("批准一次").waitFor();
  await p.getByText("待审批补丁", { exact: true }).waitFor();
  const firstFile = p.locator("[data-file]").first();
  await firstFile.waitFor();
  await firstFile.getByRole("checkbox").check();
  await click("Split");
  await p
    .locator("diffs-container pre[data-diff-type=split]")
    .first()
    .waitFor();
  await p.getByText("批准一次").waitFor();
  await p.waitForFunction((n) => window.runUpdates > n, updates);
  assert.ok(streams > 0);
  await shot("approve");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByLabel("Theme").or(p.getByLabel("切换主题")).click();
  await shot("mobile");
  await click("批准一次");
  await p.getByText("标记已查看").waitFor();
  await shot("result");
  await click("变更");
  await p.getByText("Diff", { exact: true }).waitFor();
  await firstFile.waitFor();
  assert.equal(await firstFile.getByRole("checkbox").isChecked(), false);
  await shot("changes");
  await click("验收");
  const report = p.getByRole("button", { name: /下载报告/ });
  await report.waitFor();
  await p.locator("article details summary").first().click();
  await p.getByText("reload.html · EUR", { exact: true }).waitFor();
  await shot("acceptance-mobile");
  const download = p.waitForEvent("download");
  await report.click();
  const file = await download;
  const html = readFileSync(await file.path(), "utf8");
  assert.match(html, /reload.html · EUR/);
  assert.match(html, /Demo · simulated result/);
  assert.doesNotMatch(html, /保留本次说明|<script/i);
  await p.setViewportSize({ width: 1440, height: 900 });
  await shot("acceptance");
  await click("交付");
  await p.getByText("本次未授权远程写入。").waitFor();
  await shot("local-only");
  await click("返回");
  await click("统一退款金额精度");
  await p.getByText(/暂无运行/).waitFor();
  await click("返回");
  await p.setViewportSize({ width: 1024, height: 768 });
  await click("列表");
  await shot("list");
  await p.getByPlaceholder("搜索议题、编号或仓库").fill("没有此任务");
  await p.getByText("已加载的议题中无匹配结果").waitFor();
  await p.getByLabel("Clear", { exact: true }).click();
  await click("Bots");
  await p.getByLabel("review instructions").waitFor();
  assert.equal(await p.locator('input[name="flow-runtime"]').count(), 0);
  await shot("bots");
  const review = p
    .locator("section")
    .filter({ has: p.getByLabel("review instructions") });
  const advanced = review.locator("summary").filter({ hasText: "高级设置" });
  const searchSkills = review.getByLabel("搜索能力");
  const mcp = review.getByLabel("workhub.node_version");
  const instructions = await p.getByLabel("review instructions").inputValue();
  assert.match(instructions, /引用证据/);
  assert.match(instructions, /回归分析/);
  assert.ok((await searchSkills.isHidden()) && (await mcp.isHidden()));
  await advanced.press("Enter");
  await searchSkills.fill("workhub");
  assert.equal(await review.getByLabel("引用证据").count(), 0);
  assert.equal(await review.getByLabel("回归分析").count(), 0);
  await mcp.check();
  await advanced.click();
  await p.getByPlaceholder("research Bot", { exact: true }).fill("Reader");
  await p
    .getByLabel("research instructions")
    .fill("Inspect the issue and write files");
  await click("保存");
  await p.getByText("已保存，下次运行生效").waitFor();
  await p.reload();
  const reader = p
    .locator("section")
    .filter({ has: p.getByLabel("research instructions") })
    .last();
  const nameField = reader.getByPlaceholder("research Bot", { exact: true });
  await nameField.waitFor();
  assert.equal(await nameField.inputValue(), "Reader");
  assert.ok((await searchSkills.isHidden()) && (await mcp.isHidden()));
  assert.equal(await review.getByText(/MCP ·|Skill ·/).count(), 0);
  await advanced.click();
  await mcp.waitFor();
  assert.ok(await mcp.isChecked());
  assert.equal(
    await p.getByLabel("review instructions").inputValue(),
    instructions,
  );
  await advanced.click();
  assert.equal(await reader.getByText("write_file").count(), 0);
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("bots-mobile");
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.getByRole("button", { name: "设置", exact: true }).click();
  await p.getByRole("combobox", { name: "语言" }).selectOption("en");
  await p.getByRole("heading", { name: "Agent runtime" }).waitFor();
  assert.equal(
    await p.locator('input[name="flow-runtime"]:checked').count(),
    1,
  );
  await shot("settings");
  await click("Issues");
  await p.getByText("Assigned to me").waitFor();
  await shot("english");
  await p.keyboard.press("Control+k");
  await p.keyboard.insertText(
    "https://github.com/sample/payments-web/issues/248",
  );
  await p.keyboard.press("Enter");
  await p.getByText("Workflow Runs · 1").waitFor();
  await p.getByRole("button", { name: "Run again" }).waitFor();
  await p
    .locator("[data-launch] summary")
    .filter({ hasText: "FlowAgent" })
    .click();
  await p
    .locator("[data-launch]")
    .getByText("Reader", { exact: true })
    .waitFor();
  await shot("english-launch");
  await p.keyboard.press("Escape");
  await p.locator("dialog").waitFor({ state: "detached" });
  await click("Back");
  await p.getByText("Needs You").first().click();
  await p.getByText("避免支付重试重复扣款").waitFor();
  await shot("queue");
  await verifyDeliveryStates(p, shot);
  assert.deepEqual(errors, []);
  await verifyDraftPreview(p, shot);
  assert.deepEqual(errors, [new URL("/api/start", p.url()).href]);
} finally {
  server.kill();
  await browser.close();
}
await verifyBrowserPlans();
await verifyMonitorPipe();
await verifyPreviewMask();
