import { useWorkspace } from "@/contexts/Workspace.context";
import { key, type State } from "@/models/Workspace.model";
import { issueOptions } from "@/services/Workspace.service";
import { useQuery } from "@tanstack/react-query";
import { status } from "@/locales/workspace";
import { role, roles } from "../../locales/factory";
import TeamIcon from "../TeamIcon";
import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ArrowUpRight,
  Maximize2,
  X,
  Pause,
  Play,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { MonitorFrame } from "@workhub/contracts/browser";
import { useMonitors, usePlayback } from "../../hooks/monitor.hook";
import { useDemoPreview } from "./DemoPreview";
import SkillsActivity from "./SkillsActivity";
import { RunActivity } from "./Activity";
import { Screen } from "./Screen";

export default function RunMonitors({
  states,
  single,
  open,
}: {
  states: State[];
  single?: boolean;
  open: (state: State, tab: string) => void;
}) {
  const {
    detail: { owner, demo, t },
  } = useWorkspace();
  const { history, offline } = useMonitors(
    owner,
    demo ? [] : states.map((s) => s.id),
  );
  return (
    <div>
      {offline && (
        <p role="status" className="text-warn mb-2">
          {t(
            "预览连接中断，保留上次画面，正在重连。",
            "Preview disconnected. Showing the last frame while reconnecting.",
          )}
        </p>
      )}
      <div
        className={
          single ? "min-w-0" : "grid sm:grid-cols-2 xl:grid-cols-4 gap-3"
        }
      >
        {states.map((state) => (
          <RunMonitor
            key={state.id}
            state={state}
            frames={history[state.id] ?? []}
            open={(tab) => open(state, tab)}
          />
        ))}
      </div>
    </div>
  );
}
function RunMonitor({
  state,
  frames,
  open,
}: {
  state: State;
  frames: MonitorFrame[];
  open: (tab: string) => void;
}) {
  const {
    detail: { owner, t, demo },
  } = useWorkspace();
  const { data, error, refetch, isFetching } = useQuery(
    issueOptions(owner, state.repo, state.number),
  );
  const run = data?.history.find((r) => r.id === state.id);
  const patch = run?.pending?.patch || (!run?.diffUnavailable && run?.diff);
  const index = role(state);
  const samples = useDemoPreview(state, demo);
  const skills = frames.findLast((f) => f.kind === "skills")?.skills ?? [];
  const [panel, setPanel] = useState(false);
  const media = frames.filter((f) => f.kind !== "skills");
  const playback = usePlayback(media.filter((f) => f.kind !== "activity"));
  const live = demo ? samples : playback;
  const [paused, setPaused] = useState<MonitorFrame[]>();
  const [kind, setKind] = useState<MonitorFrame["kind"]>();
  const [position, setPosition] = useState<number>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    if (!large) return;
    const d = dialog.current!;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    d.showModal();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      d.animate(
        [
          { opacity: 0, transform: "scale(.94)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 200, easing: "ease-out" },
      );
    return () => {
      d.close();
      document.body.style.overflow = old;
    };
  }, [large]);
  const source = paused ?? live;
  const selected = kind ? source.filter((f) => f.kind === kind) : source;
  const current = selected[position ?? selected.length - 1] ?? source.at(-1);
  const fallback: MonitorFrame | undefined = patch
    ? { kind: "code", text: patch.slice(0, 6000), seq: 0, id: state.id, at: 0 }
    : undefined;
  const image = source.findLast((f) => f.kind === "browser");
  const result =
    current?.kind === "tests" &&
    / · (PASS|FAIL) · /.test(current.text) &&
    image &&
    image.seq < current.seq &&
    image.text.split(" · ")[0] === current.text.split(" · ")[0] &&
    !source.some(
      (f) =>
        f.seq > image.seq && f.seq < current.seq && f.text.endsWith(" · RUN"),
    );
  const frame =
    !kind && position === undefined && result && image
      ? { ...image, text: current.text }
      : (current ?? fallback);
  const scroll = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = scroll.current;
    if (element && !paused && frame?.kind !== "browser")
      element.scrollTop = element.scrollHeight;
  }, [large, paused, frame?.seq, frame?.kind]);
  const names = {
    skills: "Skills Activity",
    activity: t("进度", "Activity"),
    code: t("代码", "Code"),
    browser: t("浏览器", "Browser"),
    tests: t("测试", "Tests"),
  };
  function close() {
    setLarge(false);
    setPaused(undefined);
    setKind(undefined);
    setPosition(undefined);
  }
  function move(to: number) {
    setPaused(source);
    setPosition(to);
  }
  function screen(big: boolean) {
    return (
      <span
        className={
          "flex flex-col rounded-lg bg-[#151518] text-zinc-100 overflow-hidden shadow-lg " +
          (big ? "h-full" : "h-44")
        }
      >
        <span className="row !gap-1.5 px-2.5 py-2 text-[11px] bg-white/5 shrink-0">
          <span className="size-2 rounded-full bg-red-400" />
          <span className="size-2 rounded-full bg-amber-300" />
          <span className="size-2 rounded-full bg-green-400" />
          <span className="truncate ml-1">{key(state)}</span>
          {!big && <Maximize2 className="size-3 ml-auto" />}
        </span>
        {!demo && !paused && state.status === "running" && (
          <RunActivity frames={media} large={big} t={t} />
        )}
        <span
          ref={big ? scroll : undefined}
          className={
            "block flex-1 min-h-0 " +
            (big ? "overflow-auto" : "overflow-hidden")
          }
        >
          {frame ? (
            <Screen
              key={frame.kind === "code" ? frame.seq : frame.kind}
              animate={!demo && !paused && !kind && state.status === "running"}
              frame={frame}
              frames={source}
              large={big}
              t={t}
            />
          ) : (
            <span className="block p-3 space-y-2 text-xs">
              <b className="block">{data?.issue.title || status(state, t)}</b>
              {error
                ? t("读取失败", "Read failed")
                : run?.events.length
                  ? run.events.slice(big ? 0 : -3).map((e, i) => (
                      <span className="block" key={i}>
                        <span className="text-sky-300">{e.step}</span> ·{" "}
                        {e.summary}
                      </span>
                    ))
                  : isFetching
                    ? t("读取中…", "Loading…")
                    : t("暂无预览画面", "No preview available")}
            </span>
          )}
        </span>
        <span className="row shrink-0 bg-black/30 px-2 py-1 text-[11px] text-zinc-300">
          {paused && <Pause className="size-3" />}
          {frame ? names[frame.kind] : t("执行记录", "Events")}
          <span className="ml-auto truncate text-sky-200">
            {demo
              ? t("模拟演示", "Demo")
              : paused
                ? t("已暂停", "Paused")
                : current
                  ? new Date(current.at).toLocaleTimeString()
                  : t("快照", "Snapshot")}
          </span>
        </span>
      </span>
    );
  }
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-label={t("放大查看 ", "Expand ") + key(state)}
        onClick={() => {
          setPanel(!demo && matchMedia("(min-width: 1024px)").matches);
          setLarge(true);
        }}
        className="w-full text-left group hover:opacity-100"
      >
        <span className="block p-1.5 rounded-xl bg-linear-to-br from-sky-600 via-indigo-400 to-orange-300 motion-safe:transition-transform motion-safe:group-hover:-translate-y-1">
          {screen(false)}
        </span>
        <span className="row mt-2 text-xs">
          <TeamIcon index={index} size={22} />
          <b>{roles(t)[index][0]}</b>
          <span className="truncate text-muted">{status(state, t)}</span>
          {!!skills.length && (
            <span className="ml-auto flex items-center gap-1 text-muted text-[11px]">
              <BookOpen className="size-3" />
              Skills
            </span>
          )}
        </span>
      </button>
      {error && (
        <button
          className="btn"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          {t("重试", "Retry")}
        </button>
      )}
      {large && (
        <dialog
          ref={dialog}
          aria-label={key(state)}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          className="m-auto w-[min(95vw,1340px)] h-[min(90dvh,780px)] rounded-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
        >
          <div className="flex flex-col h-full p-3 sm:p-5 gap-3">
            <div className="row">
              <TeamIcon index={index} />
              <h2 className="truncate">{data?.issue.title || key(state)}</h2>
              {!demo && (
                <button
                  type="button"
                  aria-label="Skills Activity"
                  aria-expanded={panel}
                  onClick={() => setPanel(!panel)}
                  className="btn ml-auto shrink-0 aria-expanded:bg-ink aria-expanded:text-paper"
                >
                  <BookOpen className="size-4" />
                  <span className="hidden sm:inline">Skills Activity</span>
                </button>
              )}
              <button
                aria-label={t("关闭", "Close")}
                className={demo ? "btn ml-auto" : "btn"}
                onClick={close}
              >
                <X />
              </button>
            </div>
            {!!source.length && (
              <div className="row flex-wrap">
                {([undefined, "code", "browser", "tests"] as const).map(
                  (v) =>
                    (!v || source.some((f) => f.kind === v)) && (
                      <button
                        key={v || "auto"}
                        className="btn aria-pressed:bg-ink aria-pressed:text-paper"
                        aria-pressed={kind === v}
                        onClick={() => {
                          setKind(v);
                          setPosition(undefined);
                        }}
                      >
                        {v ? names[v] : t("跟随步骤", "Auto")}
                      </button>
                    ),
                )}
              </div>
            )}
            <div
              className={
                "grid min-h-0 flex-1 gap-3 grid-rows-[minmax(0,1fr)] " +
                (panel ? "lg:grid-cols-[minmax(0,1fr)_320px]" : "grid-cols-1")
              }
            >
              <div
                className={
                  "min-h-0 min-w-0 " + (panel ? "hidden lg:block" : "")
                }
              >
                {screen(true)}
              </div>
              {panel && <SkillsActivity t={t} rows={skills} />}
            </div>
            <div className="row flex-wrap">
              {!!selected.length && (
                <>
                  <button
                    className="btn"
                    aria-label={
                      paused
                        ? t("继续预览", "Resume preview")
                        : t("暂停预览", "Pause preview")
                    }
                    onClick={() => {
                      setPaused(paused ? undefined : source);
                      setPosition(undefined);
                    }}
                  >
                    {paused ? <Play /> : <Pause />}
                  </button>
                  <button
                    className="btn"
                    aria-label={t("上一帧", "Previous frame")}
                    disabled={(position ?? selected.length - 1) <= 0}
                    onClick={() => move((position ?? selected.length - 1) - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <span className="hint tabular-nums">
                    {(position ?? selected.length - 1) + 1} / {selected.length}
                  </span>
                  <button
                    className="btn"
                    aria-label={t("下一帧", "Next frame")}
                    disabled={
                      position === undefined || position >= selected.length - 1
                    }
                    onClick={() => move((position ?? 0) + 1)}
                  >
                    <ChevronRight />
                  </button>
                </>
              )}
              <button
                className="btn ml-auto"
                onClick={() => {
                  close();
                  open(
                    state.status === "review"
                      ? "acceptance"
                      : run?.diff && !run.diffUnavailable && !run.pending
                        ? "changes"
                        : "runs",
                  );
                }}
              >
                {t("查看详情", "View details")}
                <ArrowUpRight />
              </button>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
