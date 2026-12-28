import { Project, type ProjectDef } from "@workhub/contracts";
import { digest } from "@workhub/contracts/digest";
interface GitProcess {
  run(
    owner: string,
    argv: string[],
    options: {
      cwd: string;
      timeoutMs: number;
      signal?: AbortSignal;
      envNames?: string[];
    },
  ): Promise<{
    code: number | null;
    error: boolean;
    reason: string | null;
    stdout: string;
    stderr: string;
  }>;
}
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { inspectScripts, inspectStack } from "./inspect.ts";
// Git arguments must reject whitespace and every ASCII control character.
// oxlint-disable-next-line no-control-regex
const invalidGitInput = /[\s\x00-\x1f]/;
export interface Preview {
  project: ProjectDef;
  repoRoot: string;
  baseCommit: string;
  resolvedRef: string;
  dirty: boolean;
  expiresAt: number;
  preflightToken: string;
}
export class Repository {
  private secret: string;
  private root: string;
  private processes: GitProcess;
  constructor(root: string, processes: GitProcess) {
    this.root = root;
    this.processes = processes;
    this.secret = randomUUID();
  }
  private async git(
    owner: string,
    args: string[],
    cwd = this.root,
    signal?: AbortSignal,
  ) {
    const r = await this.processes.run(
      owner,
      [
        "git",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        ...args,
      ],
      {
        cwd,
        timeoutMs: 120000,
        signal,
        envNames: ["GIT_SSL_CAINFO", "GIT_SSL_CAPATH"],
      },
    );
    if (r.error) throw Error("Git operation failed: " + r.stderr.slice(-500));
    return r.stdout;
  }
  stack(repoRoot: string, base: string) {
    return inspectStack(this.git.bind(this), repoRoot, base);
  }
  async scripts(value: unknown) {
    return inspectScripts(this.git.bind(this), await this.preview(value));
  }
  async preview(value: unknown): Promise<Preview> {
    const project = Project.parse(value),
      source = project.source;
    let repoRoot: string, resolvedRef: string;
    if (source.kind === "local") {
      if (!isAbsolute(source.localPath))
        throw Error("Local project requires an absolute path");
      const local = realpathSync(source.localPath);
      const root = (
        await this.git("preview", ["-C", local, "rev-parse", "--show-toplevel"])
      ).trim();
      if (realpathSync(root) !== local)
        throw Error("Choose the Git repository root explicitly: " + root);
      repoRoot = local;
      resolvedRef = "HEAD";
    } else {
      const u = source.remoteUrl;
      if (
        !/^(https:\/\/|ssh:\/\/|git@[\w.-]+:)/.test(u) ||
        invalidGitInput.test(u)
      )
        throw Error("Use a valid HTTPS or SSH Git URL");
      if (u.includes("://")) {
        const parsed = new URL(u);
        if (
          parsed.password ||
          (parsed.protocol === "https:" && parsed.username)
        )
          throw Error("Repository URLs cannot contain credentials");
      }
      if (
        source.defaultRef.startsWith("-") ||
        invalidGitInput.test(source.defaultRef)
      )
        throw Error("Invalid Git ref");
      const cache = join(this.root, "repositories");
      mkdirSync(cache, { recursive: true, mode: 0o700 });
      repoRoot = join(cache, digest(u));
      try {
        realpathSync(repoRoot);
        await this.git("preview", [
          "-C",
          repoRoot,
          "fetch",
          "--prune",
          "origin",
        ]);
      } catch {
        try {
          realpathSync(repoRoot);
          throw Error("Cannot fetch existing cache");
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
          await this.git("preview", ["clone", "--mirror", "--", u, repoRoot]);
        }
      }
      resolvedRef = source.defaultRef;
    }
    const baseCommit = (
      await this.git("preview", [
        "-C",
        repoRoot,
        "rev-parse",
        "--verify",
        resolvedRef + "^{commit}",
      ])
    ).trim();
    const dirty =
      source.kind === "local"
        ? !!(
            await this.git("preview", ["-C", repoRoot, "status", "--porcelain"])
          ).trim()
        : false;
    if (dirty && project.runDefaults?.dirtyPolicy === "refuse")
      throw Error(
        "Project refuses uncommitted changes; commit or stash them, or change the project run defaults.",
      );
    const payload = {
      project,
      repoRoot,
      baseCommit,
      resolvedRef,
      dirty,
      expiresAt: Date.now() + 900000,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url"),
      sig = createHmac("sha256", this.secret).update(encoded).digest("hex");
    return { ...payload, preflightToken: encoded + "." + sig };
  }
  async confirm(project: ProjectDef, token: string) {
    const [encoded, sig] = token.split("."),
      expected = createHmac("sha256", this.secret)
        .update(encoded || "")
        .digest("hex");
    if (
      !sig ||
      sig.length !== expected.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    )
      throw Error("Invalid preview; preview the project again");
    const data = JSON.parse(
      Buffer.from(encoded, "base64url").toString(),
    ) as Omit<Preview, "preflightToken">;
    if (data.expiresAt < Date.now() || digest(data.project) !== digest(project))
      throw Error("Project preview expired or source changed");
    if (project.source.kind === "local") {
      const now = (
        await this.git("preview", ["-C", data.repoRoot, "rev-parse", "HEAD"])
      ).trim();
      const dirty = !!(
        await this.git("preview", [
          "-C",
          data.repoRoot,
          "status",
          "--porcelain",
        ])
      ).trim();
      if (now !== data.baseCommit || dirty !== data.dirty)
        throw Error("Source context changed; confirm a new preview");
    }
    return data;
  }
  async checkout(
    id: string,
    repoRoot: string,
    commit: string,
    signal: AbortSignal,
  ) {
    const parent = join(this.root, "runs", id);
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const target = join(parent, "worktree");
    await this.git(
      id,
      ["-C", repoRoot, "worktree", "add", "--detach", target, commit],
      this.root,
      signal,
    );
    return target;
  }
  async snapshot(id: string, cwd: string) {
    const head = await this.git(id, ["-C", cwd, "rev-parse", "HEAD"]),
      diff = await this.git(id, ["-C", cwd, "diff", "--binary", "HEAD", "--"]),
      files = await this.git(id, [
        "-C",
        cwd,
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
      ]);
    const values = [head, diff];
    for (const name of files.split("\0").filter(Boolean).sort()) {
      const file = resolve(cwd, name);
      if (!file.startsWith(resolve(cwd) + sep))
        throw Error("Invalid snapshot path");
      const stat = lstatSync(file);
      values.push(name, String(stat.mode));
      if (stat.isSymbolicLink()) values.push(readlinkSync(file));
      else if (stat.isFile())
        values.push(readFileSync(file).toString("base64"));
      else throw Error("Unsupported special file");
    }
    return digest(values);
  }
  async diff(id: string, cwd: string) {
    const tracked = await this.git(id, [
      "-C",
      cwd,
      "diff",
      "--binary",
      "HEAD",
      "--",
    ]);
    const files = await this.git(id, [
      "-C",
      cwd,
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
    ]);
    const changes = [tracked];
    for (const name of files.split("\0").filter(Boolean).sort()) {
      // --no-index includes new files without staging or mutating the user's index.
      // Git uses exit 1 for a successful diff containing changes.
      const result = await this.processes.run(
        id,
        ["git", "diff", "--no-index", "--binary", "--", "/dev/null", name],
        { cwd, timeoutMs: 120000 },
      );
      if (result.reason || (result.code !== 0 && result.code !== 1))
        throw Error(
          "Cannot record new file diff: " + result.stderr.slice(-500),
        );
      changes.push(result.stdout);
    }
    return changes.join("");
  }
}
