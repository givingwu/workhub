import { useEffect, useMemo, useRef, useState } from "react";
import { parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
import {
  ChevronRight,
  FileCode2,
  Folder,
  PanelLeft,
  Search,
  Check,
  Columns2,
  Rows2,
} from "lucide-react";
import type { T } from "@/models/Workspace.model";

type Item = {
  file: FileDiffMetadata;
  plus: number;
  minus: number;
  index: number;
};
type Tree = { dirs: Map<string, Tree>; files: Item[] };
const tree = (): Tree => ({ dirs: new Map(), files: [] });
function build(items: Item[]) {
  const root = tree();
  for (const item of items) {
    let node = root;
    for (const name of item.file.name.split("/").slice(0, -1)) {
      if (!node.dirs.has(name)) node.dirs.set(name, tree());
      node = node.dirs.get(name)!;
    }
    node.files.push(item);
  }
  return root;
}
function Stats({ plus, minus }: { plus: number; minus: number }) {
  return (
    <span className="inline-flex gap-1.5 font-mono text-xs font-medium shrink-0">
      <span className="text-good">+{plus}</span>
      <span className="text-bad">−{minus}</span>
    </span>
  );
}
type TreeProps = {
  node: Tree;
  select: (i: number) => void;
  viewed: number[];
  active: number;
};
function Files({ node, ...props }: TreeProps) {
  return (
    <>
      {[...node.dirs].map(([dir, child]) => (
        <details
          key={dir}
          open
          className="[&[open]>summary>svg:first-child]:rotate-90"
        >
          <summary className="flex gap-1.5 items-center py-1.5 rounded-md hover:bg-tone text-[13px] [&>svg:first-child]:transition-transform">
            <ChevronRight className="size-3.5! text-muted" />
            <Folder className="fill-blue-400 text-blue-400" />
            {dir}
          </summary>
          <div className="ml-2 border-l pl-1.5">
            <Files {...props} node={child} />
          </div>
        </details>
      ))}
      {node.files.map((item) => (
        <button
          key={item.index}
          type="button"
          title={item.file.name}
          aria-current={props.active === item.index}
          onClick={() => props.select(item.index)}
          className="row w-full rounded-md text-[13px] text-left py-1.5 px-1 hover:bg-tone aria-current:bg-blue-500/10 aria-current:text-info"
        >
          {props.viewed.includes(item.index) ? (
            <Check className="text-good" />
          ) : (
            <FileCode2 className="text-muted" />
          )}
          <span className="grow truncate">
            {item.file.name.split("/").at(-1)}
          </span>
          <Stats {...item} />
        </button>
      ))}
    </>
  );
}
function parse(text: string) {
  try {
    const items = parsePatchFiles(text)
      .flatMap((p) => p.files)
      .map((file, index) => ({
        file,
        index,
        plus: file.hunks.reduce((n, h) => n + h.additionLines, 0),
        minus: file.hunks.reduce((n, h) => n + h.deletionLines, 0),
      }));
    if (
      items.length !== (text.match(/^diff --git /gm)?.length ?? items.length) ||
      items.reduce((n, i) => n + i.file.hunks.length, 0) !==
        (text.match(/^@@ /gm)?.length || 0)
    )
      return [];
    return items;
  } catch {
    return [];
  }
}
const toggle = (xs: number[], i: number) =>
  xs.includes(i) ? xs.filter((x) => x !== i) : [...xs, i];
type DiffProps = {
  text: string;
  t: T;
  scope: string;
};
export default function DiffView(props: DiffProps) {
  // Review progress and file indices belong to this exact revision.
  return <Review key={props.scope + "\n" + props.text} {...props} />;
}
function Review({ text, t, scope }: DiffProps) {
  const items = useMemo(() => parse(text), [text]);
  const [style, setStyle] = useState<"unified" | "split">("unified"),
    [query, search] = useState(""),
    [show, display] = useState(() => innerWidth >= 900),
    [active, focus] = useState(0),
    [collapsed, fold] = useState<number[]>([]);
  const [storage, setStorage] = useState(""),
    [viewed, mark] = useState<number[]>([]);
  const [dark, theme] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const nodes = useRef(new Map<number, HTMLElement>());
  useEffect(() => {
    const desktop = matchMedia("(min-width: 900px)");
    const resize = () => display(desktop.matches);
    desktop.addEventListener("change", resize);
    const observer = new MutationObserver(() =>
      theme(document.documentElement.classList.contains("dark")),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", resize);
    };
  }, []);
  useEffect(() => {
    let valid = true;
    crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(scope + "\n" + text))
      .then((buffer) => {
        if (!valid) return;
        const k =
          "workhub.review." + Array.from(new Uint8Array(buffer)).join(".");
        setStorage(k);
        try {
          const saved = JSON.parse(localStorage.getItem(k) || "[]");
          if (Array.isArray(saved))
            mark(items.map((i) => i.index).filter((i) => saved.includes(i)));
        } catch {}
      });
    return () => {
      valid = false;
    };
  }, [text, scope, items]);
  const list = items.filter((i) =>
    i.file.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const select = (i: number) => {
    focus(i);
    fold((old) => old.filter((n) => n !== i));
    if (innerWidth < 900) display(false);
    requestAnimationFrame(() =>
      nodes.current.get(i)?.scrollIntoView({ block: "start" }),
    );
  };
  const options = useMemo(
    () => ({
      diffStyle: style,
      themeType: dark ? ("dark" as const) : ("light" as const),
      theme: { dark: "github-dark", light: "github-light" } as const,
      preferredHighlighter: "shiki-js" as const,
      disableFileHeader: true,
      diffIndicators: "classic" as const,
      hunkSeparators: "metadata" as const,
      lineDiffType: "word" as const,
      overflow: "scroll" as const,
    }),
    [dark, style],
  );
  if (!items.length)
    return (
      <div>
        <p className="hint">
          {t(
            "无法完整解析，显示原始差异",
            "Showing raw diff because parsing was incomplete",
          )}
        </p>
        <pre>{text}</pre>
      </div>
    );
  return (
    <div className="min-w-0 space-y-3" data-review>
      <div className="row flex-wrap gap-y-3">
        <button
          type="button"
          className="btn"
          onClick={() => display(!show)}
          aria-expanded={show}
          aria-label={t("文件树", "File tree")}
        >
          <PanelLeft />
        </button>
        <strong>
          {items.length} {t("个文件", "files changed")}
        </strong>
        <Stats
          plus={items.reduce((n, i) => n + i.plus, 0)}
          minus={items.reduce((n, i) => n + i.minus, 0)}
        />
        <span className="hint ml-auto">
          {viewed.length} / {items.length} {t("已审阅", "viewed")}
        </span>
        <div className="flex rounded-md border overflow-hidden">
          {(["unified", "split"] as const).map((s) => (
            <button
              type="button"
              key={s}
              className="row px-3 py-2 text-xs font-medium aria-pressed:bg-tone aria-pressed:text-ink text-muted last:border-l"
              aria-pressed={style === s}
              onClick={() => setStyle(s)}
            >
              {s === "split" ? <Columns2 /> : <Rows2 />}
              {s === "split" ? "Split" : "Unified"}
            </button>
          ))}
        </div>
      </div>
      <div
        className={
          show
            ? "grid min-[900px]:grid-cols-[minmax(250px,21%)_minmax(0,1fr)] gap-5 items-start"
            : "min-w-0"
        }
      >
        {show && (
          <nav
            className="min-w-0 space-y-2 min-[900px]:sticky top-2 max-h-[75dvh] min-[900px]:max-h-[90dvh] overflow-auto pr-1"
            aria-label={t("变更文件", "Changed files")}
          >
            <label className="relative block">
              <Search className="text-muted absolute left-2.5 top-2.5" />
              <input
                type="search"
                className="w-full pl-8 text-[13px]"
                placeholder={t("筛选文件", "Filter files")}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <div key={query}>
              {list.length ? (
                <Files node={build(list)} {...{ select, active, viewed }} />
              ) : (
                <p className="hint">{t("无匹配文件", "No files found")}</p>
              )}
            </div>
          </nav>
        )}
        <div className="min-w-0 space-y-4">
          {items.map(({ file, index: i, plus, minus }) => {
            const closed = collapsed.includes(i);
            return (
              <section
                data-file={file.name}
                key={i}
                ref={(el) => {
                  if (el) nodes.current.set(i, el);
                  else nodes.current.delete(i);
                }}
                className="border rounded-lg min-w-0 scroll-mt-2"
              >
                <div
                  className={
                    "sticky top-0 z-10 flex gap-3 items-center flex-wrap px-3 py-2.5 bg-wash " +
                    (closed ? "rounded-lg" : "rounded-t-lg border-b")
                  }
                >
                  <button
                    type="button"
                    aria-expanded={!closed}
                    className="row min-w-0 text-left font-mono text-xs grow font-semibold"
                    onClick={() => fold(toggle(collapsed, i))}
                  >
                    <ChevronRight className={closed ? "" : "rotate-90"} />
                    <span>
                      {file.prevName && file.prevName + " → "}
                      {file.name}
                    </span>
                  </button>
                  <Stats {...{ plus, minus }} />
                  <label className="row cursor-pointer border rounded-md bg-paper px-2 py-1 text-xs has-checked:bg-blue-500/10">
                    <input
                      type="checkbox"
                      checked={viewed.includes(i)}
                      disabled={!storage}
                      onChange={() => {
                        const next = toggle(viewed, i);
                        mark(next);
                        try {
                          localStorage.setItem(storage, JSON.stringify(next));
                        } catch {}
                      }}
                    />
                    {t("已审阅", "Viewed")}
                  </label>
                </div>
                {!closed &&
                  (file.hunks.length ? (
                    <div className="overflow-hidden rounded-b-lg [overflow-wrap:normal]">
                      <FileDiff fileDiff={file} options={options} />
                    </div>
                  ) : (
                    <p className="p-4 hint">
                      {file.type} ·{" "}
                      {t(
                        "无文本变更块，请查看原始 Diff",
                        "No text hunks. See raw diff.",
                      )}
                    </p>
                  ))}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
