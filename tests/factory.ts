import type { Page } from "@playwright/test";
import assert from "node:assert/strict";

export async function verifyFactory(p: Page) {
  const main = p.locator("main");
  const nav = p.locator("aside").first();
  await nav.getByText("工厂总览").press("Enter");
  await main.getByText("Your AI engineering team, at work.").waitFor();
  await main
    .getByRole("button", { name: /payments-web/ })
    .filter({ hasText: "运行中" })
    .click();
  const cards = main.locator("[data-task]");
  await main.locator('[data-task="sample/payments-web#214"]').waitFor();
  assert.equal(await cards.count(), 3);
  await main.getByText("避免支付重试重复扣款", { exact: true }).first().click();
  await main.getByText("批准一次", { exact: true }).waitFor();
  await main.getByText("返回", { exact: true }).click();
  await main.locator('[data-task="sample/payments-web#214"]').waitFor();
  assert.equal(await cards.count(), 3);
  await nav.getByText("实时工作台").click();
  await cards.nth(11).waitFor();
  await main.getByRole("button", { name: /运行现场/ }).click();
  assert.equal(
    await main
      .getByRole("button", { name: /运行现场/ })
      .getAttribute("aria-expanded"),
    "false",
  );
  await main.getByRole("button", { name: /运行现场/ }).click();
  const expand = main.getByRole("button", {
    name: "放大查看 sample/checkout#91",
  });
  await expand.press("Enter");
  const dialog = main.getByRole("dialog");
  await dialog.getByLabel("暂停预览").click();
  await dialog.getByLabel("继续预览").click();
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await main.getByText("Review", { exact: true }).first().click();
  assert.equal(await cards.count(), 1);
  await main.getByText("清除筛选").click();
  await main
    .getByRole("button", { name: /需要你/ })
    .first()
    .click();
  await main.getByText("处理审批", { exact: true }).waitFor();
  await main.getByText("查看证据", { exact: true }).click();
  await p.waitForURL(/tab=acceptance/);
  await main.getByText("返回", { exact: true }).click();
  await main.getByText("处理审批", { exact: true }).waitFor();
  await nav.getByText("议题", { exact: true }).click();
  await p.locator("article").nth(11).waitFor();
}
