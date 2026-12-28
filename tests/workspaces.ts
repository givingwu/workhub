import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";

mkdirSync("outputs/access", { recursive: true });
const port = String(30000 + Math.floor(Math.random() * 6000)),
  url = "http://127.0.0.1:" + port;
const server = spawn(
  process.execPath,
  ["apps/server/src/index.mts", "--demo"],
  {
    env: { ...process.env, PORT: port },
  },
);
server.stderr.pipe(process.stderr);
await once(server.stdout, "data");
const browser = await chromium.launch(),
  p = await browser.newPage({ viewport: { width: 1280, height: 960 } });
const errors: (string | Error)[] = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(4500);
const btn = (name: string) => p.getByRole("button", { name, exact: true }),
  shot = (name: string) =>
    p.screenshot({
      path: "outputs/access/" + name + ".png",
      fullPage: true,
    });
try {
  await p.route("**/api/projects", async (route) => {
    const response = await route.fetch(),
      data = await response.json();
    if (typeof data[0] === "string") {
      data[0] = {
        name: data[0],
        icon: "https://icons.example.com/project.png",
      };
      data[1] = { name: data[1], icon: "https://icons.example.com/broken.png" };
    }
    await route.fulfill({ json: data });
  });
  await p.route("https://icons.example.com/*", (r) =>
    r.request().url().endsWith("broken.png")
      ? r.abort()
      : r.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="6" fill="#2465be"/><path d="M6 15 L14 23 L26 8" stroke="white" stroke-width="4" fill="none"/></svg>',
        }),
  );
  await p.goto(url);
  await btn("连接 GitHub").waitFor();
  await shot("login-after");
  await btn("连接 GitHub").click();
  await btn("设置").click();
  await btn("重新检测环境").waitFor();
  await p.locator('aside [title="sample/coral-api"] svg').waitFor();
  assert.ok(
    await p
      .locator('aside [title="sample/payments-web"] img')
      .evaluate((el) => el instanceof HTMLImageElement && el.naturalWidth > 0),
  );
  await shot("settings-after");
  await btn("连接 Qoder Cloud Agents").click();
  await btn("连接并启用").waitFor();
  await shot("connect");
  await btn("连接并启用").click();
  await p.getByText("已启用", { exact: true }).waitFor();
  await p.reload();
  await p.getByText("已启用", { exact: true }).waitFor();
  await shot("cloud");
  await btn("连接 Claude Managed Agents").click();
  await btn("连接并启用").click();
  await p
    .locator('input[value="claude-managed"]:checked')
    .waitFor({ state: "attached" });
  const claude = p.getByRole("radio", { name: /Claude Code/ });
  await claude.click();
  await p.waitForFunction(
    () =>
      document.querySelectorAll<HTMLInputElement>("input[type=radio]")[1]
        ?.checked,
  );
  await p.reload();
  await claude.waitFor();
  assert.ok(await claude.isChecked());
  await p.emulateMedia({ colorScheme: "dark" });
  await p.locator("html.dark").waitFor();
  await btn("浅色").click();
  await p.locator("html:not(.dark)").waitFor();
  await btn("跟随系统").click();
  await p.locator("html.dark").waitFor();
  await shot("dark");
  await p.getByRole("combobox").selectOption("en");
  await p.setViewportSize({ width: 390, height: 844 });
  await btn("Check runtime").waitFor();
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await shot("mobile");
  await p.getByRole("combobox").selectOption("zh");
  await p.setViewportSize({ width: 1280, height: 960 });
  await p.emulateMedia({ colorScheme: "light" });
  await btn("切换账号").click();
  await btn("打开其他工作区").click();
  await p.getByRole("alert").waitFor();
  const stopDemoRuns = () =>
    p.evaluate(async () => {
      const post = async (action: string, data = {}) =>
        (
          await fetch("/api/" + action, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          })
        ).json();
      const { owner } = await post("session");
      for (const { status, id, repo, number } of await post("states", {
        owner,
      }))
        if (["approval", "running"].includes(status))
          await post("stop", { owner, id, repo, number, revision: 0 });
    });
  await stopDemoRuns();
  await btn("切换账号").click();
  await btn("打开其他工作区").click();
  await btn("打开本地文件夹").click();
  await btn("重新扫描").waitFor();
  const localApi = p.locator('main [title="Demo/services/api"]');
  await localApi.waitFor();
  assert.equal(await localApi.locator(".font-medium").innerText(), "api");
  assert.equal(
    await p.locator('aside [title="Demo/services/api"]').innerText(),
    "api",
  );
  await localApi.click();
  await btn("全部仓库").click();
  await shot("local");
  await btn("设置").click();
  await btn("重新检测环境").waitFor();
  assert.ok(!(await claude.isChecked()));
  await btn("本地仓库").click();
  await btn("切换账号").press("Enter");
  await btn("打开其他工作区").waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await btn("切换账号").getAttribute("aria-expanded"), "false");
  await btn("切换账号").click();
  await shot("switch");
  await p.getByRole("button", { name: /@demo.*github.com/ }).click();
  await p.getByTitle("sample/payments-web", { exact: true }).first().waitFor();
  await btn("设置").click();
  await claude.waitFor();
  assert.ok(await claude.isChecked());
  await btn("切换账号").click();
  await btn("打开其他工作区").click();
  await btn("连接 GitLab").click();
  await btn("设置").click();
  await claude.waitFor();
  assert.ok(!(await claude.isChecked()));
  await stopDemoRuns();
  await btn("切换账号").click();
  await shot("accounts");
  await p.getByRole("button", { name: /@demo.*github.com/ }).click();
  await p.locator("aside").getByText("github.com", { exact: true }).waitFor();
  assert.equal(
    await p.locator("aside").getByText("gitlab.com", { exact: true }).count(),
    0,
  );
  await btn("设置").click();
  await claude.waitFor();
  assert.ok(await claude.isChecked());
  await btn("运行记录").click();
  await p.getByText(/历史记录/).waitFor();
  await p.getByText(/运行指标/).waitFor();
  await p.locator("dl dd").first().waitFor();
  await shot("activity");
  await p.reload();
  await p.getByText(/历史记录/).waitFor();
  await btn("常规").click();
  await claude.waitFor();
  await btn("切换账号").click();
  await btn("打开其他工作区").click();
  await btn("连接 GitHub").waitFor();
  await p.emulateMedia({ colorScheme: "dark" });
  await p.locator("html.dark").waitFor();
  await shot("recent");
  await btn("连接企业或自建实例").click();
  await btn("GitHub").click();
  await p.getByLabel("实例地址").fill("invalid/");
  assert.ok(await btn("连接实例").isDisabled());
  await p.getByLabel("实例地址").fill("https://github.example.com/");
  assert.ok(await btn("连接实例").isEnabled());
  await btn("连接企业或自建实例").click();
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("recent-mobile");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await p.getByRole("button", { name: /@demo.*gitlab.com/ }).click();
  await p.getByRole("link", { name: /在 GitLab 新建/ }).waitFor();
  // Exercise cloud settings without contacting a provider or storing credentials.
  await p.route("**/api/session", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), demo: false, flowRuntime: "codex" },
    });
  });
  let attempts = 0;
  const entry = {
    provider: "Zhipu",
    model: "fixture",
    id: "llm:" + "b".repeat(64),
  };
  await p.route("**/api/cloudModels", async (route) => {
    const { add } = route.request().postDataJSON();
    if (add) {
      assert.equal(add.provider, entry.provider);
      assert.equal(add.model, entry.model);
      if (++attempts === 1) {
        await route.fulfill({ status: 400, json: { error: "CLOUD_AUTH" } });
        return;
      }
    }
    await route.fulfill({
      json: { models: attempts === 2 ? [entry] : [], selected: "codex" },
    });
  });
  await p.goto("about:blank");
  await p.goto(url + "/#/settings");
  await btn("添加模型").click();
  const provider = p.locator("form select");
  await provider.selectOption(entry.provider);
  assert.equal(
    await provider.locator("optgroup").first().locator("option").count(),
    8,
  );
  await p.getByText("Qoder Cloud Agents", { exact: true }).waitFor();
  await p.getByText("Claude Managed Agents", { exact: true }).waitFor();
  const model = p.locator("input[name=model]");
  const key = p.locator("input[name=key]");
  await model.fill(entry.model);
  await key.fill("fixture-only");
  await btn("验证并保存").click();
  await p.getByRole("alert").filter({ hasText: "密钥验证失败" }).waitFor();
  assert.equal(await model.inputValue(), entry.model);
  await btn("验证并保存").click();
  await p.getByText(entry.model, { exact: true }).waitFor();
  assert.equal(await key.count(), 0);
  assert.equal(attempts, 2);
  const cloudOption = p.getByRole("radio", { name: /fixture/ });
  assert.equal(await cloudOption.isChecked(), false);
  assert.equal(
    await p.locator('input[name="flow-runtime"]:checked').inputValue(),
    "codex",
  );
  await p.route("**/api/flowRuntime", async (route) => {
    const { kind } = route.request().postDataJSON();
    assert.equal(kind, entry.id);
    const response = await p.request.post(url + "/api/session", {
      headers: { Origin: url },
      data: {},
    });
    await route.fulfill({
      json: { ...(await response.json()), demo: false, flowRuntime: kind },
    });
  });
  await cloudOption.click();
  await p
    .locator('input[value="' + entry.id + '"]:checked')
    .waitFor({ state: "attached" });

  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await shot("cloud-models");
  assert.deepEqual(errors, []);
  console.log("Workspace checks passed");
} catch (e) {
  await shot("failure");
  throw e;
} finally {
  await browser.close();
  server.kill();
}
