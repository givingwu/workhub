import { qoder } from "@workhub/runtimes/qoder.mts";
import { instanceGitOptions } from "@workhub/providers/git/gitlab-repository.ts";
import { glabEnv } from "@workhub/providers/gitlab.ts";
import {
  exec,
  check,
  PublicError,
  Platform,
} from "@workhub/providers/platform.ts";

type RemoteAccount = { host: string; provider: string };

const git = (cwd: string, args: string[], signal?: AbortSignal) =>
  exec(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "http.followRedirects=false",
      "-c",
      "protocol.file.allow=never",
      ...args,
    ],
    {
      cwd,
      signal,
      timeout: 120000,
      env: { ...glabEnv(), GIT_TERMINAL_PROMPT: "0" },
    },
  );
const origin = (a: RemoteAccount, i: { repo: string }) =>
  "https://" + a.host + "/" + i.repo + ".git";
export function verifyGitTarget(host: string, repo: string, target: string) {
  check(
    [
      "https://" + host + "/" + repo + ".git",
      "git@" + host + ":" + repo + ".git",
      "ssh://git@" + host + "/" + repo + ".git",
    ].includes(target.trim()),
    "GIT",
  );
}
export class LocalRunner {
  id = "local";
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }
  platform(
    provider: string,
    hostName?: string,
  ): Pick<Platform, "account" | "one" | "projects" | "list"> &
    Partial<Pick<Platform, "api" | "path">> {
    return new Platform(provider, hostName);
  }
  async inspect(kind = "codex") {
    if (kind === "qoder") return qoder.inspect();
    if (kind === "claude") {
      const version = await exec("claude", ["--version"])
        .then((s) => s.trim())
        .catch(() => "");
      if (!version) return { version, reason: "CLAUDE_MISSING" };
      return exec("claude", ["auth", "status"])
        .then(() => ({ version, reason: null }))
        .catch(() => ({ version, reason: "CLAUDE_LOGIN" }));
    }
    const version = await exec("codex", ["--version"])
      .then((v) => v.trim())
      .catch(() => "");
    if (!version) return { version, reason: "CODEX_MISSING" };
    try {
      await exec("codex", ["login", "status"]);
      return { version, reason: null };
    } catch {
      return { version, reason: "CODEX_LOGIN" };
    }
  }
  async runtime() {
    const info = await this.inspect();
    return info.reason ? "" : info.version;
  }
  async preview(a: RemoteAccount, i: { repo: string }, kind = "codex") {
    const { version: runtime, reason } = await this.inspect(kind);
    check(!reason, reason);
    try {
      const remote = origin(a, i);
      const config =
        a.provider === "GitHub" && a.host === "github.com"
          ? []
          : instanceGitOptions(remote, a.provider);
      const target = await git(this.root, [
        ...config,
        "ls-remote",
        "--get-url",
        remote,
      ]);
      if (a.provider === "GitLab") check(target.trim() === remote, "GIT");
      else verifyGitTarget(a.host, i.repo, target);
      const info = await git(this.root, [
        ...config,
        "ls-remote",
        "--symref",
        origin(a, i),
        "HEAD",
      ]);
      const branch = info.match(/ref: refs\/heads\/(.+)\sHEAD/)?.[1],
        base = info.match(/^([a-f0-9]{40,64})\sHEAD/m)?.[1];
      check(branch && base);
      return { branch, base, runtime };
    } catch {
      throw new PublicError("GIT");
    }
  }
}
