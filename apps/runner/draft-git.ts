import { digest } from "@workhub/bots/workflow.mts";
import { instanceGitOptions } from "@workhub/providers/git/gitlab-repository.ts";
import { glabEnv } from "@workhub/providers/gitlab.ts";
import { check, exec } from "@workhub/providers/platform.ts";
import { commitIdentity } from "./commit-identity.ts";
import { checkMessage } from "./commit-message.ts";
import type { Preview, Publication } from "./run.types.ts";
import { validBranch } from "./task-branch.ts";

type Git = (...args: string[]) => Promise<string>;
export type Target = Preview & { publication: Publication };
export const remoteFor = (r: Target) =>
  "https://" + r.account.host + "/" + r.issue.repo + ".git";
export function gitClient(r: Target, cwd: string, index?: string) {
  const url = remoteFor(r);
  const opts = instanceGitOptions(url, r.account.provider);
  const env = Object.fromEntries(
    Object.entries(glabEnv()).filter(([key]) => !key.startsWith("GIT_")),
  );
  return (...args: string[]) =>
    exec(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "push.followTags=false",
        "-c",
        "push.recurseSubmodules=no",
        ...opts,
        ...args,
      ],
      {
        cwd,
        env: {
          ...env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_TERMINAL_PROMPT: "0",
          ...(index ? { GIT_INDEX_FILE: index } : {}),
        },
        timeout: 90000,
      },
    );
}
// Build a single-parent commit without moving HEAD or mutating the verified index.
export async function prepareCommit(
  r: Pick<Target, "base" | "publication">,
  identity: Awaited<ReturnType<typeof commitIdentity>>,
  git: Git,
) {
  await checkMessage(r.publication.title);
  const base = r.base;
  check((await git("rev-parse", "HEAD")).trim() === base, "STALE");
  await git("read-tree", base);
  const names = async () =>
    [
      await git("diff", "--name-only", "--no-renames", "-z", base, "--"),
      await git("ls-files", "--others", "--exclude-standard", "-z"),
    ]
      .join("")
      .split("\0")
      .filter(Boolean);
  const paths = await names();
  check(
    paths.length && paths.every((f) => r.publication.files.includes(f)),
    "FILES",
  );
  await git("add", "-A", "--", ...paths);
  const tree = (await git("write-tree")).trim();
  const changed = (
    await git("diff", "--name-only", "--no-renames", "-z", base, tree)
  )
    .split("\0")
    .filter(Boolean);
  check(digest(changed.sort()) === digest(paths.sort()), "FILES");
  const staged = await git(
    "diff",
    "--cached",
    "--no-ext-diff",
    "--no-textconv",
    base,
    "--",
  );
  check(
    !/^Binary files |^\+(?!\+\+).*?(?:PRIVATE KEY|gh[pousr]_|github_pat_|glpat-|(?:password|secret|api[_-]?key)\s*[:=])/im.test(
      staged,
    ),
    "FILES",
  );
  await git("diff", "--quiet", tree, "--");
  const commit = (
    await git(
      "-c",
      "author.name=" + identity.name,
      "-c",
      "author.email=" + identity.email,
      "-c",
      "committer.name=" + identity.name,
      "-c",
      "committer.email=" + identity.email,
      "commit-tree",
      tree,
      "-p",
      base,
      "-m",
      r.publication.title,
    )
  ).trim();
  check(/^[a-f0-9]{40,64}$/.test(commit), "GIT");
  const authors = await git(
    "show",
    "-s",
    "--format=%an%x00%ae%x00%cn%x00%ce",
    commit,
  );
  check(
    authors.trimEnd() ===
      [identity.name, identity.email, identity.name, identity.email].join("\0"),
    "AUTH",
  );
  return commit;
}
export async function pushDraftBranch<
  T extends Pick<Target, "base" | "branch" | "publication" | "publishDraft"> & {
    issue: { number: number };
  },
>(git: Git, url: string, run: T, commit: string) {
  check(run.publishDraft === true, "APPROVAL");
  const ref = "refs/heads/" + run.publication.branch;
  check(
    validBranch(run.issue.number, run.publication) &&
      run.publication.branch !== run.branch,
    "STALE",
  );
  check((await git("rev-parse", commit + "^")).trim() === run.base, "STALE");
  const parent = run.publication.previous ? run.base : "";
  await git(
    "push",
    "--porcelain",
    "--force-with-lease=" + ref + ":" + parent,
    url,
    commit + ":" + ref,
  );
}
