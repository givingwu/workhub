import { stripVTControlCharacters } from "node:util";
import type { MonitorFrame, SkillActivity } from "@workhub/contracts/browser";
import { safe } from "../reports/history.ts";
import { open } from "node:fs/promises";

type Frame = Omit<MonitorFrame, "id">;
const TTL_MS = 120000;
const clean = (text: string) =>
  safe(text, 6000)
    .split("\n")
    .map((line) =>
      /(?:authorization|password|cookie|secret|token|api[_-]?key|private key|\/Users\/|\/home\/)/i.test(
        line,
      )
        ? "[redacted]"
        : line,
    )
    .join("\n")
    .slice(0, 6000);

// One bounded, short-lived buffer per run. No model messages, argv, or raw logs.
export class RunMonitor {
  private seq = 0;
  private runs = new Map<string, { frames: Frame[]; expiry: NodeJS.Timeout }>();
  private push(
    id: string,
    kind: Frame["kind"],
    text: string,
    image?: string,
    target?: Frame["target"],
    skills?: SkillActivity[],
  ) {
    const prior = this.runs.get(id);
    clearTimeout(prior?.expiry);
    this.runs.delete(id);
    const frames = prior?.frames ?? [];
    if (skills) {
      const previous = frames.findIndex((f) => f.kind === "skills");
      if (previous >= 0) frames.splice(previous, 1);
    }
    frames.push({
      seq: ++this.seq,
      at: Date.now(),
      kind,
      text: clean(text),
      image,
      target,
      skills,
    });
    if (frames.length > 16)
      frames.splice(frames[0].kind === "skills" ? 1 : 0, 1);
    if (image) {
      const images = frames.filter((f) => f.image);
      if (images.length > 6) {
        // Retain checkpoints over intermediate samples, always keeping the newest frame.
        const oldest =
          images.slice(0, -1).find((f) => f.text.includes(" · sample ")) ??
          images[0];
        frames.splice(frames.indexOf(oldest), 1);
      }
    }
    this.runs.set(id, {
      frames,
      expiry: setTimeout(() => this.runs.delete(id), TTL_MS).unref(),
    });
    if (this.runs.size > 12) {
      const oldest = this.runs.keys().next().value!;
      clearTimeout(this.runs.get(oldest)?.expiry);
      this.runs.delete(oldest);
    }
  }
  since(id: string, seq: number) {
    return this.runs.get(id)?.frames.filter((f) => f.seq > seq) ?? [];
  }
  skill(
    id: string,
    agent: string,
    kind: SkillActivity["kind"],
    skill: string,
    proof?: string,
  ) {
    if (
      !/^[\w.:@/-]{1,180}$/.test(skill) &&
      !(kind === "index" && skill === "")
    )
      return;
    if (/(?:secret|password|token|api[_-]?key|\/Users\/|\/home\/)/i.test(skill))
      return;
    const prior =
      this.runs.get(id)?.frames.find((f) => f.kind === "skills")?.skills ?? [];
    const key = clean(agent).slice(0, 80);
    const same = (row: SkillActivity) =>
      row.agent === key && row.kind === kind && row.skill === skill;
    const count = (prior.find(same)?.count ?? 0) + 1;
    const next = [
      { agent: key, kind, skill, count, at: Date.now(), proof },
      ...prior.filter((row) => !same(row)),
    ].slice(0, 64);
    this.push(id, "skills", "", undefined, undefined, next);
  }
  activity(
    id: string,
    phase: "analysis" | "implementation" | "verification" | "coordinating",
    count = 0,
  ) {
    this.push(id, "activity", phase + " " + count);
  }
  code(id: string, diff: string) {
    if (!diff) return;
    const snippet = diff.slice(-6000);
    if (
      this.runs
        .get(id)
        ?.frames.findLast((f) => f.kind !== "activity" && f.kind !== "skills")
        ?.text !== clean(snippet)
    )
      this.push(id, "code", snippet);
  }
  // The capability gateway appends a trace after each tool call. Observe writes
  // without copying its arguments or running Git continuously on an idle tree.
  observeWrites(
    id: string,
    trace: string,
    diff?: () => Promise<string>,
    report?: (count: number) => void,
    traceCall?: (value: unknown) => void,
  ) {
    let size = 0,
      calls = 0,
      busy = false,
      closed = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const file = await open(trace, "r");
        try {
          const next = (await file.stat()).size;
          if (next === size || closed) return;
          const start = Math.max(size, next - 65536);
          if (next <= start) return;
          const buf = Buffer.alloc(next - start);
          const { bytesRead } = await file.read(buf, 0, buf.length, start);
          const lines = buf.toString("utf8", 0, bytesRead);
          const end = lines.lastIndexOf("\n");
          if (end < 0) return;
          size = start + Buffer.byteLength(lines.slice(0, end + 1));
          const records = lines
            .slice(0, end)
            .split("\n")
            .filter((line) => line.startsWith('{"type":"tool.called",'));
          if (traceCall && !closed)
            for (const line of records) {
              if (!line.includes('"name":"read_pstack"')) continue;
              try {
                traceCall(JSON.parse(line));
              } catch {
                /* An incomplete trace is reconciled on completion. */
              }
            }
          if (records.length && !closed) report?.((calls += records.length));
          if (!diff || !lines.slice(0, end).includes('"name":"write_file"'))
            return;
        } finally {
          await file.close();
        }
        const patch = await diff();
        if (!closed) this.code(id, patch);
      } catch {
        /* The trace may not yet exist. Preview never affects execution. */
      } finally {
        busy = false;
      }
    }, 900).unref();
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }
  browser(id: string, label: string, line: string) {
    if (line.length > 180080) return;
    const [step, descriptor, image] = line.split(" ");
    const [action, ...coords] = (descriptor ?? "").split(",");
    let target: Frame["target"];
    if (coords.length) {
      if (coords.length !== 4 || coords.some((v) => !/^\d{1,5}$/.test(v)))
        return;
      const [x, y, width, height] = coords.map(Number);
      if (x >= width || y >= height || width > 16384 || height > 16384) return;
      target = { x, y, width, height };
    }
    if (
      !/^\d{1,4}$/.test(step) ||
      !["load", "click", "assert", "aim", "sample"].includes(action) ||
      !image ||
      image.length > 180000 ||
      !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(image)
    )
      return;
    this.push(
      id,
      "browser",
      label + " · " + action + " " + step,
      image,
      target,
    );
  }
  test(id: string, label: string, result: string) {
    this.push(id, "tests", label + " · " + result);
  }
  line(id: string, label: string, line: string) {
    if (line.length > 512) return;
    // Only project known test-runner progress, never arbitrary command output.
    const value = stripVTControlCharacters(line).trim();
    const count = value.match(
      /^(?:ℹ\s*)?(?:tests?|pass|fail|suites|skipped|duration_ms)\s+\d+(?:\.\d+)?\b|^\d+ (?:passed|failed|skipped)\b|^(?:not )?ok \d+\b|^Browser step \d+ passed$/i,
    );
    if (count) this.test(id, label, count[0]);
    else if (/^(PASS|FAIL|✓|✗|✔|✖)\s/.test(value))
      this.test(id, label, /^(PASS|✓|✔)/.test(value) ? "✓" : "✗");
  }
}
