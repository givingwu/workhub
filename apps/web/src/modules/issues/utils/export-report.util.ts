export function exportReport(element: HTMLElement, id: string) {
  const doc = document.implementation.createHTMLDocument("Workhub · " + id);
  const meta = doc.createElement("meta");
  meta.setAttribute("charset", "utf-8");
  const style = doc.createElement("style");
  style.textContent =
    "[data-pair]{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))}[data-pair]>div{padding:12px;background:#f5f7f9;border-radius:8px;min-width:0}[data-pair] span+span{float:right}[data-pair] code{display:block;margin:10px 0}body{max-width:920px;margin:32px auto;padding:0 20px;font:15px/1.6 system-ui;color:#20262e;overflow-wrap:anywhere}section,article{border:1px solid #d1d9e0;border-radius:10px;padding:18px;margin:14px 0}pre{white-space:pre-wrap;background:#f5f7f9;padding:10px}summary{cursor:pointer}.text-good{color:#147337}.text-bad{color:#b42318}.hint{color:#56616d;font-size:13px}h2{font-size:19px}";
  const viewport = doc.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  doc.head.append(meta, viewport, style);
  const report = element.cloneNode(true) as HTMLElement;
  report.querySelectorAll("details").forEach((detail) => {
    detail.open = true;
  });
  doc.body.append(report);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["<!doctype html>", doc.documentElement.outerHTML], {
      type: "text/html;charset=utf-8",
    }),
  );
  link.download = "acceptance-" + id + ".html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
