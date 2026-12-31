import type { MonitorFrame } from "@workhub/contracts/browser";
import type { T } from "@/models/Workspace.model";
import { useEffect, useRef, useState } from "react";
import { BrowserFrame } from "./BrowserFrame";
import { DemoBrowser } from "./DemoPreview";

export function Screen({
  animate,
  frame,
  frames,
  large,
  t,
}: {
  animate: boolean;
  frame: MonitorFrame;
  frames: MonitorFrame[];
  large: boolean;
  t: T;
}) {
  const code = frame.kind === "code";
  const editor = useRef<HTMLSpanElement>(null);
  const [end, setEnd] = useState(() =>
    code &&
    animate &&
    Date.now() - frame.at < 4000 &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : frame.text.length,
  );
  const replay = code && end < frame.text.length;
  const progress = useRef(end);
  useEffect(() => {
    if (!replay || !animate) return;
    const started = performance.now();
    const initial = progress.current;
    const duration =
      Math.min(3600, frame.text.length * 4) * (1 - initial / frame.text.length);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = setInterval(() => {
      const elapsed = reduced.matches ? duration : performance.now() - started;
      progress.current = Math.ceil(
        initial +
          (frame.text.length - initial) * Math.min(1, elapsed / duration),
      );
      setEnd(progress.current);
      if (elapsed >= duration) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [replay, animate, frame.text.length]);
  useEffect(() => {
    const pane = editor.current?.parentElement;
    if (pane && code && animate) pane.scrollTop = pane.scrollHeight;
  }, [end, code, animate]);
  if (frame.kind === "browser")
    return (
      <span className="flex h-full flex-col justify-center [container-type:inline-size]">
        {frame.image ? (
          <BrowserFrame frame={frame} animate={animate} />
        ) : (
          <span
            className={
              "mx-auto w-full [container-type:inline-size] " +
              (large ? "max-w-[70vh]" : "max-w-[175px]")
            }
          >
            <DemoBrowser step={frame.seq} />
          </span>
        )}
        <span
          className={
            "block shrink-0 text-center truncate py-1 text-xs " +
            (frame.text.includes(" · PASS")
              ? "text-emerald-300"
              : frame.text.includes(" · FAIL")
                ? "text-rose-300"
                : "text-sky-200")
          }
        >
          {frame.text}
        </span>
      </span>
    );
  const lines = code
    ? (replay ? frame.text.slice(0, end) : frame.text).split("\n")
    : frames
        .filter((f) => f.kind === "tests" && f.seq <= frame.seq)
        .map((f) => f.text);
  return (
    <span
      ref={editor}
      className={
        "block font-mono " +
        (large ? "text-[13px] p-4 leading-6" : "text-[11px] p-2 leading-[18px]")
      }
    >
      {code && (
        <span className="sticky top-0 z-10 flex items-center gap-2 bg-[#202027] rounded px-2 py-1 text-sky-200 text-[11px]">
          <span className="truncate">
            {frame.text.match(/^\+\+\+ b\/(.+)$/m)?.[1] || "Diff"}
          </span>
          {replay && (
            <span className="ml-auto shrink-0 text-amber-300">
              {t("变更回放", "Diff replay")}
            </span>
          )}
        </span>
      )}
      {(large ? lines : lines.slice(-4)).map((line, i) => (
        <span
          key={i}
          className={
            "block min-h-4 " +
            (large ? "whitespace-pre-wrap break-all " : "truncate ") +
            (/^(\+|✓|PASS)|· (PASS|✓)/.test(line)
              ? "text-emerald-300 bg-emerald-400/10"
              : /^(-|✗|FAIL)|· (FAIL|✗)/.test(line)
                ? "text-rose-300 bg-rose-400/10"
                : line.startsWith("@@") || line.includes("RUN")
                  ? "text-sky-300"
                  : "text-zinc-200")
          }
        >
          {code && (
            <span
              aria-hidden="true"
              className="inline-block w-6 text-zinc-500 text-right mr-2"
            >
              {Math.max(0, large ? 0 : lines.length - 4) + i + 1}
            </span>
          )}
          {code && line.startsWith("+")
            ? line
                .split(
                  /("[^"]*"|'[^']*'|\b(?:import|type|export|function|default|const|return|from|as|interface)\b)/g,
                )
                .map((word, j) =>
                  j % 2 ? (
                    <span
                      key={j}
                      className={
                        /^["']/.test(word)
                          ? "text-amber-200"
                          : "text-violet-300"
                      }
                    >
                      {word}
                    </span>
                  ) : (
                    word
                  ),
                )
            : line}
          {replay &&
            i === (large ? lines.length : Math.min(lines.length, 4)) - 1 && (
              <span className="inline-block w-0.5 h-[1em] bg-sky-200 align-middle" />
            )}
        </span>
      ))}
      {!lines.length && t("等候输出", "Waiting for output")}
    </span>
  );
}
