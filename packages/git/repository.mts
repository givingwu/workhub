import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { Project, type ProjectDef } from "@workhub/contracts/contracts.mts";
import {
  PackageScripts,
  ProjectScripts,
} from "@workhub/contracts/project-scripts.mts";
import { digest } from "@workhub/contracts/digest.mts";
import type { ProcessManager } from "@workhub/tools/process.mts";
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
  private processes: Pick<ProcessManager, "run">;
  constructor(root: string, processes: Pick<ProcessManager, "run">) {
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
  // Read indicators from the pinned tree, never run repository scripts or follow checkout symlinks.
  async stack(repoRoot: string, base: string) {
    const manifests = [
      "package.json",
      "tsconfig.json",
      "pom.xml",
      "go.mod",
      "Cargo.toml",
      "pyproject.toml",
      "requirements.txt",
      "build.gradle",
      "build.gradle.kts",
      "Gemfile",
      "composer.json",
    ];
    const names = new Set(
      (
        await this.git("stack", [
          "-C",
          repoRoot,
          "ls-tree",
          "--name-only",
          base,
          "--",
          ...manifests,
        ])
      ).split("\n"),
    );
    const indicators = manifests.filter((name) => names.has(name));
    if (names.has("package.json")) {
      const size = Number(
        await this.git("stack", [
          "-C",
          repoRoot,
          "cat-file",
          "-s",
          base + ":package.json",
        ]),
      );
      if (size <= 262144) {
        const raw = await this.git("stack", [
          "-C",
          repoRoot,
          "show",
          base + ":package.json",
        ]);
        try {
          const pkg = JSON.parse(raw);
          for (const name of [
            "vue",
            "vue-router",
            "react",
            "next",
            "express",
            "koa",
            "fastify",
            "hono",
            "typescript",
            "@angular/core",
            "on-headers",
            "on-finished",
          ]) {
            if (
              ["dependencies", "devDependencies", "peerDependencies"].some(
                (group) => Object.hasOwn(pkg?.[group] ?? {}, name),
              )
            )
              indicators.push(name);
          }
        } catch {
          /* Invalid manifests still count as a file indicator. */
        }
      }
    }
    return indicators;
  }
  async scripts(value: unknown) {
    const preview = await this.preview(value);
    const files = await this.git("scripts", [
      "-C",
      preview.repoRoot,
      "ls-tree",
      "--name-only",
      preview.baseCommit,
      "--",
      "package.json",
    ]);
    if (!files.trim()) return ProjectScripts.parse({ scripts: [] });
    const manifest = PackageScripts.parse(
      JSON.parse(
        await this.git("scripts", [
          "-C",
          preview.repoRoot,
          "show",
          preview.baseCommit + ":package.json",
        ]),
      ),
    );
    const declared = manifest.packageManager?.split("@")[0];
    let manager = ["npm", "pnpm", "yarn", "bun"].includes(declared || "")
      ? declared!
      : "npm";
    if (!declared) {
      const locks = await this.git("scripts", [
        "-C",
        preview.repoRoot,
        "ls-tree",
        "--name-only",
        preview.baseCommit,
        "--",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
      ]);
      if (locks.includes("pnpm-lock.yaml")) manager = "pnpm";
      else if (locks.includes("yarn.lock")) manager = "yarn";
      else if (locks.includes("bun.lock")) manager = "bun";
    }
    return ProjectScripts.parse({
      scripts: Object.keys(manifest.scripts).map((name) => ({
        name,
        command: [manager, "run", name],
        selected: /(^|[:._-])tests?($|[:._-])/i.test(name),
      })),
    });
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
