import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";
export interface ProcessLog {
  relativePath: string;
  digest: string;
  size: number;
}
export interface ProcessResult {
  log?: ProcessLog;
  code: number | null;
  stdout: string;
  stderr: string;
  reason: string | null;
  error: boolean;
}
const envNames = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TEMP",
  "LANG",
  "LC_ALL",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "SSH_AUTH_SOCK",
  "GIT_SSH_COMMAND",
];
export function minimalEnv(extra: string[] = []): Record<string, string> {
  return Object.fromEntries(
    [...new Set([...envNames, ...extra])]
      .filter((k) => process.env[k] !== undefined)
      .map((k) => [k, process.env[k]!]),
  );
}
export class ProcessManager {
  private children = new Map<string, Set<ChildProcess>>();
  private stoppers = new WeakMap<ChildProcess, (reason: string) => void>();
  private logRoot: string | undefined;
  constructor(logRoot?: string) {
    this.logRoot = logRoot;
  }
  async run(
    owner: string,
    argv: string[],
    options: {
      cwd: string;
      attemptId?: string;
      stdin?: string;
      timeoutMs?: number;
      signal?: AbortSignal;
      onPreview?: (frame: string) => void;
      onLine?: (line: string) => void;
      envNames?: string[];
      maxOutput?: number;
    },
  ): Promise<ProcessResult> {
    if (options.signal?.aborted)
      throw options.signal.reason || Error("Cancelled");
    return new Promise((resolve) => {
      let stdout = "",
        stderr = "",
        buffer = "",
        reason: string | null = null,
        closed = false;
      let outputBytes = 0;
      let hardTimer: ReturnType<typeof setTimeout> | undefined;
      const relativePath =
        this.logRoot && options.attemptId && /^run-[a-zA-Z0-9-]+$/.test(owner)
          ? join(
              "runs",
              owner,
              "processes",
              "process-" + randomUUID() + ".jsonl",
            )
          : undefined;
      if (relativePath)
        mkdirSync(join(this.logRoot!, "runs", owner, "processes"), {
          recursive: true,
          mode: 0o700,
        });
      const stream = relativePath
        ? createWriteStream(join(this.logRoot!, relativePath), {
            flags: "wx",
            mode: 0o600,
          })
        : undefined;
      const logHash = createHash("sha256");
      let logSize = 0,
        logFailed = false;
      let finishLog: (() => void) | undefined;
      const log = (entry: unknown) => {
        if (!stream || logFailed) return;
        const line = JSON.stringify(entry) + "\n";
        logHash.update(line);
        logSize += Buffer.byteLength(line);
        stream.write(line);
      };
      stream?.on("error", () => {
        logFailed = true;
        stop("log_error");
        finishLog?.();
      });
      log({
        type: "started",
        runId: owner,
        attemptId: options.attemptId || null,
        argv,
        cwd: options.cwd,
        at: new Date().toISOString(),
      });
      const child = spawn(argv[0], argv.slice(1), {
        cwd: options.cwd,
        env: {
          ...minimalEnv(options.envNames),
          ...(options.onPreview ? { WORKHUB_PREVIEW_PIPE: "1" } : {}),
        },
        shell: false,
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe", options.onPreview ? "pipe" : "ignore"],
      });
      const preview = child.stdio[3];
      if (options.onPreview && preview && "read" in preview) {
        let pending = "";
        preview.on("error", () => preview.destroy());
        preview.on("data", (chunk: Buffer) => {
          pending += chunk.toString("ascii");
          const lines = pending.split("\n");
          pending = lines.pop()!;
          if (pending.length > 180080) pending = "";
          for (const line of lines) {
            try {
              options.onPreview?.(line);
            } catch {
              /* A dropped preview cannot fail a command. */
            }
          }
        });
      }
      const group = this.children.get(owner) || new Set();
      group.add(child);
      this.children.set(owner, group);
      const stop = (why: string) => {
        if (closed || reason) return;
        reason = why;
        try {
          if (process.platform !== "win32" && child.pid)
            process.kill(-child.pid, "SIGTERM");
          else child.kill("SIGTERM");
        } catch {}
        hardTimer = setTimeout(() => {
          if (closed) return;
          try {
            if (process.platform !== "win32" && child.pid)
              process.kill(-child.pid, "SIGKILL");
            else child.kill("SIGKILL");
          } catch {}
        }, 1500);
        hardTimer.unref();
      };
      this.stoppers.set(child, stop);
      const cancel = () => stop("cancelled");
      options.signal?.addEventListener("abort", cancel, { once: true });
      const timer = setTimeout(
        () => stop("timeout"),
        options.timeoutMs || 600000,
      );
      const max = options.maxOutput || 2 * 1024 * 1024;
      child.stdout!.setEncoding("utf8");
      child.stderr!.setEncoding("utf8");
      const consume = (channel: "stdout" | "stderr", data: string) => {
        if (reason) return;
        const bytes = Buffer.from(data),
          available = Math.max(0, max - outputBytes);
        const chunk = new TextDecoder().decode(bytes.subarray(0, available), {
          stream: true,
        });
        outputBytes += Buffer.byteLength(chunk);
        log({ type: channel, data: chunk, at: new Date().toISOString() });
        if (channel === "stderr") stderr += chunk;
        else {
          stdout += chunk;
          buffer += chunk;
          while (buffer.includes("\n")) {
            const index = buffer.indexOf("\n");
            try {
              options.onLine?.(buffer.slice(0, index));
            } catch (error) {
              stderr += (error as Error).message;
              stop("callback_error");
            }
            buffer = buffer.slice(index + 1);
          }
        }
        if (bytes.length > available) stop("output_limit");
      };
      child.stdout!.on("data", (data: string) => consume("stdout", data));
      child.stderr!.on("data", (data: string) => consume("stderr", data));
      child.on("error", (e) => {
        stderr += e.message;
        reason = "spawn_error";
      });
      child.on("close", (code, signal) => {
        if (signal && !reason) reason = "signal:" + signal;
        closed = true;
        clearTimeout(timer);
        clearTimeout(hardTimer);
        this.stoppers.delete(child);
        options.signal?.removeEventListener("abort", cancel);
        if (buffer.trim() && !reason) {
          try {
            options.onLine?.(buffer);
          } catch (e) {
            stderr += (e as Error).message;
            reason = "callback_error";
          }
        }
        if (process.platform !== "win32" && child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {}
        }
        group.delete(child);
        if (!group.size) this.children.delete(owner);
        log({ type: "ended", code, reason, at: new Date().toISOString() });
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          resolve({
            code,
            stdout,
            stderr,
            reason: logFailed ? "log_error" : reason,
            error: logFailed || reason !== null || code !== 0,
            ...(relativePath && !logFailed
              ? {
                  log: {
                    relativePath,
                    digest: logHash.digest("hex"),
                    size: logSize,
                  },
                }
              : {}),
          });
        };
        finishLog = finish;
        if (stream && !logFailed) stream.end(finish);
        else finish();
      });
      child.stdin!.on("error", () => {});
      child.stdin!.end(options.stdin || "");
    });
  }
  cancel(owner: string) {
    for (const child of this.children.get(owner) || [])
      this.stoppers.get(child)?.("cancelled");
  }
  close() {
    for (const owner of this.children.keys()) this.cancel(owner);
  }
}
