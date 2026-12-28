import assert from "node:assert/strict";

// Simulate provider responses on a read-only route. The demo cannot publish.
export async function verifyDeliveryStates(
  page: import("@playwright/test").Page,
  shot: (name: string) => Promise<void>,
) {
  const url = new URL(page.url());
  url.hash = "/issues/248?repo=sample%2Fpayments-web&tab=delivery";
  const branch = "fix/issue-248-restore-currency";
  const draftUrl = "https://github.com/sample/payments-web/pull/9";
  // Start a new document so the previous run cannot be served from Query cache.
  await page.goto("about:blank");
  let delivery: { status: string; reason?: string; url?: string };
  await page.route("**/api/issue", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const run = data.history[0];
    run.visualReportVersion = "fixture";
    run.publishDraft = true;
    run.publication = {
      title: "Restore currency",
      files: ["currency.ts"],
      branch,
    };
    run.delivery = { ...delivery, branch, at: run.ended };
    await route.fulfill({ response, json: data });
  });
  for (const [record, heading] of [
    [{ status: "unknown", reason: "RESTART" }, "Check remote state"],
    [{ status: "blocked", reason: "EVIDENCE" }, "Delivery blocked"],
    [{ status: "draft", url: draftUrl }, "Draft created"],
  ] as [typeof delivery, string][]) {
    delivery = record;
    if (page.url() === url.href) await page.reload();
    else await page.goto(url.href);
    await page.getByRole("heading", { name: heading }).waitFor();
    const draft = page.getByRole("link", { name: "Open draft" });
    if (record.url) assert.equal(await draft.getAttribute("href"), draftUrl);
    else {
      assert.equal(await draft.count(), 0);
      await page.getByRole("alert").waitFor();
    }
    await shot("delivery-" + record.status);
  }

  const report = `<h1>Browser acceptance</h1><script>window.reportScript = true</script>
    <article class="focus"><h2>Safe text<small>通过</small></h2>
    <a href="javascript:alert(1)">Open</a><section><div><b>Before</b></div><div><b>After</b></div></section></article>`;
  await page.route("**/api/visualReport", (route) =>
    route.fulfill({ json: { html: report } }),
  );
  await page.getByRole("button", { name: "Acceptance", exact: true }).click();
  await page.getByRole("heading", { name: "Browser acceptance" }).waitFor();
  const link = page.getByRole("link", { name: /View delivered draft/ });
  assert.equal(await link.getAttribute("href"), draftUrl);
  await shot("acceptance-draft-link");
  assert.equal(await page.locator("article a").count(), 0);
  assert.equal(await page.evaluate(() => window.reportScript), undefined);
  await page.getByRole("button", { name: /Not passed/ }).click();
  await page.getByText("No matching scenarios.").waitFor();
  await page.getByRole("button", { name: "Execution evidence" }).click();
  assert.equal(await page.getByText("Browser acceptance").count(), 0);
}
