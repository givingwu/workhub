import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { ProcessManager } from "../packages/runtime/src/local/process.mts";
import { RunMonitor } from "../apps/runner/src/execution/monitor.ts";

export async function verifyMonitorPipe() {
  const manager = new ProcessManager();
  const monitor = new RunMonitor();
  const fixture = {
    framework: "dom",
    test: `const b=document.createElement('button'); b.textContent='Add'; b.style.width='120px'; b.disabled=true;
    const timer=setInterval(()=>b.textContent+='.',100);
    setTimeout(()=>{clearInterval(timer); b.disabled=false},850);
    b.onclick=()=>b.textContent='Added'; document.body.append(b)`,
    clicks: ["button"],
    observe: [{ selector: "button", property: "text" }],
    expected: '["Added"]',
  };
  const script = fileURLToPath(
    new URL(
      "../apps/runner/src/verification/component-check.mts",
      import.meta.url,
    ),
  );
  const result = await manager.run(
    "monitor",
    [process.execPath, script, JSON.stringify(fixture)],
    {
      cwd: process.cwd(),
      onPreview: (line) => monitor.browser("monitor", "example", line),
    },
  );
  assert.equal(result.code, 0, result.stderr);
  const frames = monitor.since("monitor", 0);
  assert.ok(frames.some((f) => f.text.includes(" · sample")));
  assert.deepEqual(
    frames.filter((f) => !f.text.includes(" · sample")).map((f) => f.text),
    ["example · load 0", "example · aim 1", "example · click 1"],
  );
  const click = frames.find((f) => f.text.endsWith("click 1"))!;
  assert.ok(click.target);
  assert.deepEqual(
    click.target,
    frames.find((f) => f.text.endsWith("aim 1"))?.target,
  );
  assert.notEqual(frames[0].image, click.image);
  assert(!result.stdout.includes(frames[0].image!));
  assert.match(result.stdout, /WORKHUB_SCREENSHOT=iVBOR/);
  return frames;
}

export async function verifyPreviewMask() {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const fixture = {
      framework: "dom",
      test: `document.body.innerHTML='<div style="position:absolute;top:0;left:0;display:flex"><input type="checkbox" checked><input type="radio"><input type="text"><input type="password"><div data-private><input type="checkbox"></div><input type="radio" data-sensitive><textarea></textarea><div contenteditable></div></div>'
 for (const e of document.querySelectorAll("input,textarea,[contenteditable]")) e.style.cssText="margin:0;width:60px;height:60px;box-sizing:border-box;border:0;appearance:none;background:green"`,
      clicks: [],
      observe: [{ selector: "input", property: "count" }],
      expected: "[6]",
    };
    const manager = new ProcessManager();
    const monitor = new RunMonitor();
    const script = fileURLToPath(
      new URL(
        "../apps/runner/src/verification/component-check.mts",
        import.meta.url,
      ),
    );
    const result = await manager.run(
      "mask",
      [process.execPath, script, JSON.stringify(fixture)],
      {
        cwd: process.cwd(),
        onPreview: (line) => monitor.browser("mask", "mask", line),
      },
    );
    assert.equal(result.code, 0, result.stderr);
    const image = monitor.since("mask", 0)[0].image!;
    const masked = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = "data:image/jpeg;base64," + src;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      return Array.from({ length: 8 }, (_, i) => {
        const [r, g, b] = ctx.getImageData(i * 60 + 30, 30, 1, 1).data;
        return r > 210 && b > 210 && g < 60;
      });
    }, image);
    assert.deepEqual(masked, [
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  } finally {
    await browser.close();
  }
}
