import type { Page, Locator } from "@playwright/test";
import { writeSync } from "node:fs";

// Keep the normal Playwright click and assertions. Sample changes between
// checkpoints through the same masked pipe, without injecting page scripts.
export function browserPreview(page: Page, enabled = true) {
  const active = enabled && process.env.WORKHUB_PREVIEW_PIPE === "1";
  let last: Buffer | undefined,
    step = 0,
    point = "",
    busy = false;
  let timer: NodeJS.Timeout | undefined;
  async function capture(
    action: "load" | "aim" | "click" | "assert" | "sample",
  ) {
    if (!active) return;
    busy = true;
    const label = step + " " + action + point;
    try {
      const image = await page.screenshot({
        type: "jpeg",
        quality: 55,
        timeout: 500,
        mask: [
          page.locator(
            "input:not([type=checkbox i],[type=radio i]),textarea,[contenteditable],[data-private],[data-sensitive]",
          ),
        ],
      });
      if (image.length > 135000 || (action === "sample" && last?.equals(image)))
        return;
      last = image;
      const bytes = Buffer.from(label + " " + image.toString("base64") + "\n");
      let offset = 0;
      while (offset < bytes.length) {
        const written = writeSync(3, bytes, offset);
        if (!written) return;
        offset += written;
      }
    } catch {
      // A missed preview must not change the check result.
    } finally {
      busy = false;
    }
  }
  function stop() {
    clearInterval(timer);
  }
  return {
    async start() {
      if (!active) return;
      await capture("load");
      timer = setInterval(() => {
        if (!busy) void capture("sample");
      }, 150).unref();
      page.once("close", stop);
    },
    async aim(target: Locator, index: number) {
      if (!active) return;
      step = index;
      point = "";
      const viewport = page.viewportSize();
      const box = await target.boundingBox({ timeout: 200 }).catch(() => null);
      if (!viewport || !box) return;
      const x = Math.round(box.x + box.width / 2),
        y = Math.round(box.y + box.height / 2);
      if (x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) return;
      point = ["", x, y, viewport.width, viewport.height].join(",");
      await capture("aim");
    },
    async checkpoint(index: number, click: boolean) {
      step = index;
      if (!click) point = "";
      await capture(click ? "click" : "assert");
    },
    stop,
  };
}
