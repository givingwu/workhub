import { browserPreview } from "./browser-preview.ts";
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  bundleComponent,
  type Framework,
  type ReadSource,
} from "./component-bundle.mts";
import { readSource } from "./regression.mts";

const selector = z.string().min(1).max(180);
export const browserScenario = z
  .object({
    test: z.string().min(10).max(3800),
    clicks: z.array(selector).max(8),
    observe: z
      .array(
        z
          .object({
            selector,
            property: z.enum([
              "count",
              "text",
              "checked",
              "value",
              "visible",
              "height",
              "width",
              "scrollHeight",
              "scrollTop",
              "top",
            ]),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    expected: z.string().max(800),
  })
  .strict();
const input = browserScenario.extend({
  framework: z.enum(["vue2", "vue3", "react", "dom"]),
});
export async function runBrowser(
  test: z.infer<typeof browserScenario>,
  framework: Framework,
  read: ReadSource,
  capture = false,
) {
  const expected: unknown = JSON.parse(test.expected);
  if (!Array.isArray(expected) || expected.length !== test.observe.length)
    throw Error("Expected one JSON array element per observation");
  const { script, loaded, styles } = await bundleComponent(
    test.test,
    framework,
    read,
  );
  // Ubuntu may restrict user namespaces to the system Chrome installation.
  // Always require a sandbox, including when falling back to bundled Chromium.
  const systemChrome =
    process.platform === "linux" && existsSync("/opt/google/chrome/chrome");
  const browser = await chromium.launch({
    chromiumSandbox: true,
    ...(systemChrome ? { channel: "chrome" } : {}),
  });
  try {
    const context = await browser.newContext({
      serviceWorkers: "block",
      offline: true,
      acceptDownloads: false,
      viewport: { width: 1100, height: 700 },
    });
    await context.route("**/*", (route) => route.abort());
    await context.routeWebSocket("**/*", (ws) => ws.close());
    const page = await context.newPage();
    page.setDefaultTimeout(2500);
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text().slice(0, 200));
    });
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 220)));
    const timer = setTimeout(() => void browser.close(), 12000);
    try {
      await page.setContent(
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-workhub'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><style>body{font:16px system-ui;padding:24px}table{border-collapse:collapse}td,th{padding:8px;border:1px solid #ddd}</style><div id="app"></div>`,
      );
      if (styles) await page.addStyleTag({ content: styles });
      await page.evaluate((code) => {
        const el = document.createElement("script");
        el.nonce = "workhub";
        el.textContent = code;
        document.head.append(el);
      }, script);
      const settle = () =>
        page.evaluate(
          () =>
            new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        );
      await settle();
      const preview = browserPreview(page, capture);
      await preview.start();
      let step = 0;
      let missing: string | undefined;
      for (const selector of test.clicks) {
        const target = page.locator("css=" + selector);
        if (!(await target.count())) {
          missing = selector;
          break;
        }
        await preview.aim(target, ++step);
        await target.click();
        await settle();
        await preview.checkpoint(step, true);
      }
      preview.stop();
      const actual: unknown[] = [];
      for (const { selector, property } of test.observe) {
        const all = page.locator("css=" + selector);
        const first = all.first();
        const n = await all.count();
        actual.push(
          property === "count"
            ? n
            : property === "visible"
              ? await first.isVisible()
              : !n
                ? null
                : property === "text"
                  ? (await first.innerText()).trim()
                  : property === "checked"
                    ? await first.isChecked()
                    : property === "value"
                      ? await first.inputValue()
                      : await first.evaluate(
                          (element, key) =>
                            Math.round(
                              key === "scrollHeight" || key === "scrollTop"
                                ? element[key]
                                : element.getBoundingClientRect()[key],
                            ),
                          property,
                        ),
        );
      }
      if (
        errors.length ||
        page.url() !== "about:blank" ||
        !(await page.locator("body *:visible").count())
      )
        throw Error(
          errors.join(", ") || "No visible component or unexpected navigation",
        );
      if (JSON.stringify(actual).length > 2048)
        throw Error("Observation too large");
      if (capture)
        console.log(
          "WORKHUB_SCREENSHOT=" +
            (
              await page.screenshot({
                animations: "disabled",
                mask: [page.locator("input[type=password]")],
              })
            ).toString("base64"),
        );
      return {
        actual,
        expected,
        loaded,
        missing,
        passed: !missing && isDeepStrictEqual(actual, expected),
      };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await browser.close();
  }
}
if (import.meta.main) {
  try {
    const test = input.parse(JSON.parse(process.argv[2]));
    const result = await runBrowser(test, test.framework, readSource, true);
    console.log(JSON.stringify(result));
    if (!result.passed) process.exitCode = 1;
  } catch (error) {
    console.error(String(error).slice(0, 400));
    process.exitCode = 2;
  }
}
