import { readFileSync, existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { check } from "@workhub/contracts/errors";

const text = z.string().trim().min(1).max(180);
const action = z
  .object({
    click: text.optional(),
    visible: text.optional(),
    first: z.object({ selector: text, equals: text }).optional(),
  })
  .strict()
  .refine((a) => a.visible || a.first);
export type BrowserAction = z.infer<typeof action>;
export const BrowserPlan = z.object({
  root: z.string().refine(isAbsolute),
  scenarios: z.array(z.array(action).min(1).max(12)).max(30).optional(),
});
export function browserChecks(
  browser: z.infer<typeof BrowserPlan>,
  criteria: string[],
) {
  const manifest = JSON.parse(
    readFileSync(join(browser.root, "package.json"), "utf8"),
  );
  const vue = manifest.scripts?.serve === "vue-cli-service serve";
  const vite = manifest.scripts?.dev === "vite";
  check(vue || vite, "WORKFLOW");
  const launch = vue
    ? "@vue/cli-service/bin/vue-cli-service.js"
    : "vite/bin/vite.js";
  check(existsSync(join(browser.root, "node_modules", launch)), "WORKFLOW");
  const scenarios =
    browser.scenarios ??
    criteria.map((line) => {
      const m = line.match(
        /^(?:点击「([^」]+)」后显示「([^」]+)」|Click "([^"]+)" then see "([^"]+)")$/i,
      );
      check(m, "WORKFLOW");
      return [
        action.parse({ click: m?.[1] ?? m?.[3], visible: m?.[2] ?? m?.[4] }),
      ];
    });
  check(scenarios.length === criteria.length, "WORKFLOW");
  return {
    steps: scenarios.map((actions) => [
      vue ? "Vue CLI · Chromium" : "Vite · Chromium",
      ...actions.map((a) =>
        [
          a.click && "Click “" + a.click + "”",
          a.visible && "Visible “" + a.visible + "”",
          a.first && a.first.selector + " = " + a.first.equals,
        ]
          .filter(Boolean)
          .join(" → "),
      ),
    ]),
    checks: scenarios.map((actions, i) => ({
      id: "browser-" + (i + 1),
      criterionIds: ["AC-" + (i + 1)],
      kind: "e2e",
      requireScreenshot: true,
      command: [
        process.execPath,
        fileURLToPath(
          new URL(
            "../../../../apps/runner/src/browser-check.ts",
            import.meta.url,
          ),
        ),
        JSON.stringify({ root: browser.root, launch, actions }),
      ],
    })),
  };
}
