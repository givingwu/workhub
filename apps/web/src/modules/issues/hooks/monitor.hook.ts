import { monitorFrame, type MonitorFrame } from "@workhub/contracts/browser";
import { useEffect, useState } from "react";

type History = Record<string, MonitorFrame[]>;
function append(frames: MonitorFrame[], frame: MonitorFrame) {
  const prior = frames.at(-1);
  if (prior && prior.seq >= frame.seq) return frames;
  const next =
    frame.kind === "skills"
      ? [...frames.filter((f) => f.kind !== "skills"), frame]
      : [...frames, frame];
  const same = next.filter((f) => f.kind === frame.kind);
  if (same.length > (frame.image ? 24 : frame.kind === "activity" ? 2 : 40))
    next.splice(next.indexOf(same[0]), 1);
  return next;
}
export function useMonitors(owner: string, ids: string[]) {
  const key = JSON.stringify(ids);
  const [history, setHistory] = useState<History>({});
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const requested = JSON.parse(key) as string[];
    if (!requested.length) return;
    let controller: AbortController | undefined;
    let timer: number | undefined;
    function stop() {
      clearTimeout(timer);
      controller?.abort();
    }
    async function connect() {
      stop();
      if (document.hidden) return;
      controller = new AbortController();
      const signal = controller.signal;
      let delay = 500;
      try {
        const response = await fetch("/api/monitor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ owner, ids: requested }),
          signal,
        });
        if (
          !response.ok ||
          !response.body ||
          !response.headers
            .get("content-type")
            ?.includes("application/x-ndjson")
        )
          throw Error("Unavailable");
        const reader = response.body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        let pending = "";
        setOffline(false);
        while (!signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          const lines = (pending + value).split("\n");
          pending = lines.pop()!;
          if (pending.length > 240000) throw Error("Oversize preview");
          const frames = lines
            .filter(Boolean)
            .map((line) => monitorFrame.parse(JSON.parse(line)));
          if (frames.length && !signal.aborted)
            setHistory((prev) => {
              const next: History = {};
              for (const id of requested) next[id] = prev[id] ?? [];
              for (const f of frames)
                if (requested.includes(f.id))
                  next[f.id] = append(next[f.id], f);
              return next;
            });
        }
      } catch {
        if (signal.aborted) return;
        setOffline(true);
        delay = 5000;
      }
      if (!signal.aborted) timer = window.setTimeout(connect, delay);
    }
    const change = () => void connect();
    document.addEventListener("visibilitychange", change);
    change();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", change);
    };
  }, [key, owner]);
  return { history, offline };
}

// Fast checks can emit several screenshots in a single network chunk. Give each
// browser action a short dwell time and catch up when the buffer grows.
export function usePlayback(frames: MonitorFrame[]) {
  const [seq, setSeq] = useState(0);
  const index = frames.findIndex((f) => f.seq > seq);
  const next = index < 0 ? undefined : frames[index];
  const last = frames.at(-1);
  const current = frames[index - 1];
  const pending = frames.slice(index);
  const target = next && pending.length > 32 ? pending.at(-24) : next;
  const delay =
    current?.kind === "browser"
      ? current.text.includes(" · sample")
        ? 110
        : current.text.includes(" · aim")
          ? 340
          : 520
      : current?.kind === "code"
        ? Math.max(
            65,
            Math.min(3600, current.text.length * 4) -
              (next ? next.at - current.at : 0),
          )
        : 65;
  useEffect(() => {
    if (!target) return;
    const timer = setTimeout(() => setSeq(target.seq), delay);
    return () => clearTimeout(timer);
  }, [target, delay]);
  return !last || index < 0 ? frames : frames.slice(0, Math.max(1, index));
}
