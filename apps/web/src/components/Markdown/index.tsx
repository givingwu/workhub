import { createContext, useContext, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import gfm from "remark-gfm";
import { useQuery } from "@tanstack/react-query";
import { usePreferences } from "../../services/Workspace.service";
import { Skeleton } from "../Skeleton";
import type { Issue, T } from "../../models/Workspace.model";

function Diagram({ code, t }: { code: string; t: T }) {
  const dark = usePreferences((s) => s.dark);
  const diagram = useQuery({
    queryKey: ["mermaid", dark, code],
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      if (code.length > 50000) throw Error("Diagram too large");
      const { render } = await import("mermaid");
      return render("diagram", code, {
        config: { theme: dark ? "dark" : "neutral", securityLevel: "strict" },
      });
    },
  });
  if (diagram.isFetching) return <Skeleton />;
  if (!diagram.data)
    return (
      <div role="alert" className="space-y-2">
        <span className="text-warn">
          {t(
            "Mermaid 图表无法渲染，已显示源码。",
            "Cannot render Mermaid. Showing source.",
          )}
        </span>{" "}
        <button
          type="button"
          className="btn"
          onClick={() => void diagram.refetch()}
        >
          {t("重试", "Retry")}
        </button>
        <pre>{code}</pre>
      </div>
    );
  const { svg, width, height } = diagram.data;
  // Isolate untrusted SVG and its styles from the workbench. No scripts or network.
  return (
    <div className="overflow-auto max-h-[70vh] rounded-md border p-3">
      <iframe
        title={t("Mermaid 图表", "Mermaid diagram")}
        sandbox=""
        className="mx-auto border-0 pointer-events-none"
        style={{
          width: `min(100%, ${Math.ceil(width)}px)`,
          minWidth: Math.min(280, width),
          height: "auto",
          aspectRatio: `${width} / ${height + 2}`,
        }}
        tabIndex={-1}
        width={Math.ceil(width)}
        height={Math.ceil(height) + 2}
        srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><style>html{color-scheme:${dark ? "dark" : "light"};background:${dark ? "#171717" : "#fff"}}body{margin:0}svg{display:block}</style>${svg}`}
      />
    </div>
  );
}

const InLink = createContext(false);

function IssueImage({
  src,
  alt,
  title,
  t,
}: {
  src?: string;
  alt: string;
  title?: string;
  t: T;
}) {
  const linked = useContext(InLink);
  const [state, setState] = useState<"pending" | "ready" | "error">("pending");
  const [attempt, retry] = useState(0);
  if (
    !src?.startsWith("https://") ||
    new URL(src).username ||
    new URL(src).password
  )
    return <span>{alt || t("图片不可用", "Image unavailable")}</span>;
  if (state === "error")
    return (
      <span
        role="alert"
        className="inline-flex flex-wrap gap-2 items-center text-sm text-muted"
      >
        {t("图片加载失败", "Image failed to load")}
        {!linked && (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                retry((n) => n + 1);
                setState("pending");
              }}
            >
              {t("重试", "Retry")}
            </button>
            <a href={src} target="_blank" rel="noopener noreferrer">
              {t("查看原图", "Open original")}
            </a>
          </>
        )}
      </span>
    );
  return (
    <span
      className="relative inline-block max-w-full align-middle"
      aria-busy={state === "pending"}
    >
      {state === "pending" && (
        <span
          role="status"
          aria-label={t("图片加载中", "Loading image")}
          className="block w-72 max-w-full h-32 rounded-md bg-line motion-safe:animate-pulse"
        />
      )}
      <img
        key={attempt}
        src={src}
        alt={alt}
        title={title}
        referrerPolicy="no-referrer"
        decoding="async"
        className={
          state === "pending"
            ? "absolute inset-0 opacity-0"
            : "block max-w-full h-auto rounded-md"
        }
        onLoad={() => setState("ready")}
        onError={() => setState("error")}
      />
    </span>
  );
}

const MarkdownContext = createContext<{ base: string; t: T } | null>(null);
function link(base: string, href?: string) {
  if (!href) return undefined;
  try {
    const url = new URL(href, base);
    if (["https:", "http:", "mailto:"].includes(url.protocol)) return url.href;
  } catch {
    return undefined;
  }
}

const MarkdownLink: NonNullable<Components["a"]> = ({ href, children }) => {
  const { base } = useContext(MarkdownContext)!;
  return (
    <a href={link(base, href)} target="_blank" rel="noopener noreferrer">
      <InLink.Provider value={true}>{children}</InLink.Provider>
    </a>
  );
};
const MarkdownImage: NonNullable<Components["img"]> = ({ src, alt, title }) => {
  const { base, t } = useContext(MarkdownContext)!;
  let path = typeof src === "string" ? src : undefined;
  if (path?.startsWith("/uploads/") && base.includes("/-/issues/"))
    path = base.split("/-/issues/")[0] + path;
  const url = link(base, path);
  return <IssueImage key={url} src={url} alt={alt ?? ""} title={title} t={t} />;
};
export default function Markdown({ issue, t }: { issue: Issue; t: T }) {
  return (
    <div className="space-y-4 text-[15px] leading-6 [overflow-wrap:anywhere] [&_h1]:border-b [&_h1]:pb-2 [&_h2]:border-b [&_h2]:pb-2 [&_h2]:text-xl [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_li]:my-1 [&_.task-list-item]:list-none [&_input]:mr-1 [&_blockquote]:border-l-4 [&_blockquote]:pl-4 [&_blockquote]:text-muted [&_a]:text-info [&_a]:underline [&_code]:rounded [&_code]:bg-tone [&_code]:px-1 [&_code]:text-[.9em] [&_pre]:overflow-auto [&_pre]:whitespace-pre [&_pre]:break-normal [&_pre_code]:p-0 [&_pre_code]:text-[13px] [&_th]:border [&_td]:border [&_th]:px-3 [&_td]:px-3 [&_th]:py-1.5 [&_td]:py-1.5 [&_tbody_tr:nth-child(even)]:bg-wash">
      <MarkdownContext.Provider value={{ base: issue.url, t }}>
        <ReactMarkdown
          skipHtml
          remarkPlugins={[gfm]}
          components={{
            a: MarkdownLink,
            img: MarkdownImage,
            table: ({ children }) => (
              <div className="overflow-x-auto">
                <table>{children}</table>
              </div>
            ),
            pre: ({ node, children }) => {
              const block = node?.children[0];
              if (
                block?.type === "element" &&
                block.tagName === "code" &&
                Array.isArray(block.properties.className) &&
                block.properties.className.includes("language-mermaid")
              ) {
                const text = block.children[0];
                return (
                  <Diagram
                    code={text?.type === "text" ? text.value : ""}
                    t={t}
                  />
                );
              }
              return <pre>{children}</pre>;
            },
          }}
        >
          {issue.body}
        </ReactMarkdown>
      </MarkdownContext.Provider>
    </div>
  );
}
