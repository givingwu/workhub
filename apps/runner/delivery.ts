export interface RemoteDraft {
  number?: number;
  iid?: number;
  html_url?: string;
  web_url?: string;
  state?: string;
  draft?: boolean;
  head?: { ref?: string; sha?: string; repo?: { full_name?: string } };
  base?: { ref?: string };
  user?: { login?: string };
  body?: string;
  source_branch?: string;
  target_branch?: string;
  sha?: string;
  source_project_id?: number;
  target_project_id?: number;
  author?: { username?: string };
  description?: string;
}

import type { RunExecutor } from "./engine.mts";
import type { LocalRunner } from "./runner.ts";
import type { Publication, Preview, StoredRun, Delivery } from "./run.types.ts";
type Git = (...args: string[]) => Promise<string>;
interface Reader {
  get(key: string): unknown;
}
interface RemoteService extends Reader {
  root: string;
  runner: Pick<LocalRunner, "platform" | "preview">;
}
type Target = Preview & { publication: Publication };
interface DraftIdentity {
  branch: string;
  issue: { repo: string };
  publication: { branch: string; previous?: string };
  account: { login: string };
  previousRun?: string;
  base: string;
}
interface Description {
  account: { provider: string };
  id: string;
  issue: { number: number };
  branch: string;
  publication: { branch: string; title: string };
  base: string;
  scope: string;
  acceptancePlan: { expected: string }[];
}
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { check, exec, PublicError } from "@workhub/providers/platform.ts";
import { glabEnv } from "@workhub/providers/gitlab.ts";
import { gitlabOptions } from "@workhub/git/gitlab-repository.ts";
import { digest } from "@workhub/bots/workflow.mts";
import { requireVerified } from "./acceptance.ts";
import { safe } from "./history.ts";

export function publicationFor(
  issue: { number: number },
  config:
    | { scope?: string; delivery?: Omit<Publication, "branch"> }
    | undefined,
  plan: ReturnType<typeof import("./acceptance.ts").planFor>,
): Publication {
  check(
    config?.delivery &&
      config.scope &&
      plan.length &&
      config.delivery.files.length &&
      plan.every((c) => c.checks.length && c.steps.length),
    "DRAFT_PLAN",
  );
  const { title, files } = config.delivery;
  check(
    files.every(
      (f) =>
        /^[\w.-]+(?:\/[\w.-]+)*$/.test(f) &&
        !/(^|\/)\.(?:git|env)|(^|\/)\.\.?($|\/)|\.(pem|key|p12)$/i.test(f),
    ),
    "DRAFT_PLAN",
  );
  for (const text of [title, config.scope, ...plan.map((c) => c.expected)])
    check(
      safe(text) === text &&
        !/(?:authorization|cookie|secret)\s*[:=]|[a-z]:\\Users\\/i.test(text) &&
        !/[\r\n@<>]|https?:|\/Users\/|\/home\/|\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#/i.test(
          text,
        ),
      "DRAFT_PLAN",
    );
  return { branch: "workhub/issue-" + issue.number, files, title };
}
export function requestFor<
  T extends Description & { account: { provider: string } },
>(r: T, commit: string) {
  const { issue, account, publication: p } = r;
  const gh = account.provider === "GitHub";
  const quote = (str: string) => str.replace(/[\\*`_[\]~|]/g, "\\$&");
  const description = [
    "Related to #" + issue.number,
    quote(r.scope),
    "## Acceptance",
    ...r.acceptancePlan.map((row) => "- [x] " + quote(row.expected)),
    "Local checks and independent review passed on the submitted tree. Remote CI and maintainer review are pending.",
    "Base `" + r.base + "` · Head `" + commit + "` · Run `" + r.id + "`",
  ].join("\n\n");
  return gh
    ? {
        title: p.title,
        head: p.branch,
        base: r.branch,
        body: description,
        draft: true,
      }
    : {
        title: "Draft: " + p.title,
        source_branch: p.branch,
        target_branch: r.branch,
        description,
      };
}
export function checkDraft(
  r: DraftIdentity,
  item: RemoteDraft,
  gh: boolean,
  head: string,
) {
  const target = gh ? item.base?.ref : item.target_branch;
  const source = gh ? item.head?.ref : item.source_branch;
  const external = gh
    ? item.head?.repo?.full_name !== r.issue.repo
    : !item.source_project_id ||
      item.source_project_id !== item.target_project_id;
  const url = gh ? item.html_url : item.web_url;
  check(
    item.draft === true &&
      item.state === (gh ? "open" : "opened") &&
      !external &&
      url === r.publication.previous &&
      target === r.branch &&
      source === r.publication.branch &&
      (gh ? item.head?.sha : item.sha) === head &&
      (gh ? item.user?.login : item.author?.username) === r.account.login,
    "STALE",
  );
}
function checkBranch(r: Target, refs: string) {
  if (r.publication.previous)
    check(
      refs.trim() === r.base + "\trefs/heads/" + r.publication.branch,
      "STALE",
    );
  else check(!refs.trim(), "EXISTS");
}
async function ensureRemote(service: RemoteService, r: Target) {
  const { account, issue, publication: p } = r;
  const platform = service.runner.platform(account.provider, account.host);
  check(
    digest(await platform.account()) === digest(account) &&
      digest(service.get("account")) === digest(account),
    "AUTH",
  );
  check(platform.api && platform.path, "DRAFT_PERMISSION");
  const project = platform.path(issue.repo);
  const gh = account.provider === "GitHub";
  const endpoint = project + (gh ? "/pulls" : "/merge_requests");
  const [fresh, base, existing] = await Promise.all([
    platform.one(issue.repo, issue.number),
    service.runner.preview(account, issue),
    platform.api(
      endpoint +
        (gh
          ? "?state=open&head=" +
            encodeURIComponent(issue.repo.split("/")[0] + ":" + p.branch)
          : "?state=opened&source_branch=" + encodeURIComponent(p.branch)),
    ),
  ]);
  check(Array.isArray(existing), "ACCESS");
  if (p.previous) {
    check(existing.length === 1, "STALE");
    const item = existing[0];
    const prior = service.get("run:" + r.previousRun) as Description & {
      delivery: Delivery;
    };
    check(
      prior?.delivery?.url === p.previous && prior.delivery.commit === r.base,
      "STALE",
    );
    checkDraft(r, item, gh, r.base);
    const old = requestFor(prior, r.base);
    // Never replace a description edited by a maintainer.
    check(
      (gh ? item.body : item.description) === (gh ? old.body : old.description),
      "STALE",
    );
  } else check(!existing.length, "EXISTS");
  check(
    !fresh.closed &&
      fresh.title === issue.title &&
      fresh.body === issue.body &&
      base.branch === r.branch &&
      base.base === (r.targetBase ?? r.base),
    "STALE",
  );
  return { endpoint, gh };
}
export async function preflight(service: RemoteService, r: Target) {
  check(r.publication.branch !== r.branch, "STALE");
  const remote = await ensureRemote(service, r);
  const { gh } = remote;
  const platform = service.runner.platform(r.account.provider, r.account.host);
  check(platform.api && platform.path, "DRAFT_PERMISSION");
  const project = await platform.api(platform.path(r.issue.repo));
  check(
    !project.archived &&
      (gh
        ? project.permissions?.push
        : Math.max(
            project.permissions?.project_access?.access_level ?? 0,
            project.permissions?.group_access?.access_level ?? 0,
          ) >= 30),
    "DRAFT_PERMISSION",
  );
  const git = gitClient(r, service.root);
  checkBranch(
    r,
    await git("ls-remote", remoteFor(r), "refs/heads/" + r.publication.branch),
  );
  return remote;
}
const remoteFor = (r: Target) =>
  "https://" + r.account.host + "/" + r.issue.repo + ".git";
function gitClient(r: Target, cwd: string, index?: string) {
  const url = remoteFor(r);
  const opts = gitlabOptions(url);
  if (r.account.provider === "GitHub")
    opts[opts.length - 3] =
      "credential.https://github.com.helper=!gh auth git-credential";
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
  _state: unknown,
  git: Git,
) {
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
      "user.name=Workhub",
      "-c",
      "user.email=workhub@localhost",
      "commit-tree",
      tree,
      "-p",
      base,
      "-m",
      r.publication.title,
    )
  ).trim();
  check(/^[a-f0-9]{40,64}$/.test(commit), "GIT");
  return commit;
}
async function writeDraft(
  service: RemoteService,
  r: Target & StoredRun & { scope: string },
  commit: string,
  { gh, endpoint }: Awaited<ReturnType<typeof ensureRemote>>,
) {
  const fields = requestFor(r, commit);
  const previous = r.publication.previous;
  let method = "POST",
    body: Record<string, string | boolean | undefined> = fields;
  if (previous) {
    const number = previous.split("/").at(-1);
    check(/^\d+$/.test(number ?? ""), "STALE");
    endpoint += "/" + number;
    const platform = service.runner.platform(
      r.account.provider,
      r.account.host,
    );
    check(platform.api, "DRAFT_PERMISSION");
    const item = await platform.api(endpoint);
    checkDraft(r, item, gh, commit);
    const old = requestFor(
      service.get("run:" + r.previousRun) as Description,
      r.base,
    );
    check(
      (gh ? item.body : item.description) === (gh ? old.body : old.description),
      "STALE",
    );
    method = gh ? "PATCH" : "PUT";
    body = gh ? { body: fields.body } : { description: fields.description };
  }
  const args = ["api", "--hostname", r.account.host, endpoint, "-X", method];
  for (const [k, v] of Object.entries(body))
    args.push(typeof v === "boolean" ? "-F" : "-f", k + "=" + v);
  const result = JSON.parse(
    await exec(gh ? "gh" : "glab", args, gh ? {} : { env: glabEnv() }),
  );
  const number = gh ? result.number : result.iid;
  const url =
    "https://" +
    r.account.host +
    "/" +
    r.issue.repo +
    (gh ? "/pull/" : "/-/merge_requests/") +
    number;
  check(
    Number.isSafeInteger(number) &&
      (!previous || url === previous) &&
      url === (gh ? result.html_url : result.web_url) &&
      result.draft === true &&
      (gh ? result.head?.sha : result.sha) === commit,
    "REMOTE",
  );
  return url;
}
// The remote may move between preview and push. The lease must match the
// recorded parent, and a continuation must be a direct child of that parent.
export async function pushDraftBranch<
  T extends Pick<Target, "base" | "branch" | "publication" | "publishDraft"> & {
    issue: { number: number };
  },
>(git: Git, url: string, run: T, commit: string) {
  check(run.publishDraft === true, "APPROVAL");
  const ref = "refs/heads/" + run.publication.branch;
  check(
    run.publication.branch === "workhub/issue-" + run.issue.number &&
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

export async function deliver(
  service: RemoteService & { flow: Pick<RunExecutor, "view"> },
  record: StoredRun,
  save: (patch: Delivery) => void,
) {
  let stage = "checking";
  let dir;
  try {
    check(
      record.publishDraft === true && record.publication && record.scope,
      "APPROVAL",
    );
    const r = {
      ...record,
      publication: record.publication,
      scope: record.scope,
    };
    const s = await service.flow.view(r.flowId);
    requireVerified(r, s);
    const remote = await preflight(service, r);
    dir = await mkdtemp(join(tmpdir(), "workhub-draft-"));
    check(s.worktree, "GIT");
    const git = gitClient(r, s.worktree, join(dir, "index"));
    const ref = "refs/heads/" + r.publication.branch,
      url = remoteFor(r);
    check(
      (await git("remote", "get-url", "--push", "origin")).trim() === url &&
        (await git("ls-remote", "--get-url", url)).trim() === url,
      "GIT",
    );
    checkBranch(r, await git("ls-remote", url, ref));
    const commit = await prepareCommit(r, s, git);
    const fresh = await service.flow.view(r.flowId);
    requireVerified(r, fresh);
    check(
      s.revision === fresh.revision &&
        s.verifiedSnapshot === fresh.verifiedSnapshot &&
        digest(service.get("account")) === digest(r.account),
      "STALE",
    );
    stage = "pushing";
    save({ status: stage, commit });
    await pushDraftBranch(git, url, r, commit);
    stage = "creating";
    save({ status: stage });
    const refs = await git("ls-remote", url, ref, "refs/heads/" + r.branch);
    check(
      refs.includes(commit + "\t" + ref + "\n") &&
        refs.includes(
          (r.targetBase ?? r.base) + "\trefs/heads/" + r.branch + "\n",
        ),
      "STALE",
    );
    check(digest(service.get("account")) === digest(r.account), "AUTH");
    const link = await writeDraft(service, r, commit, remote);
    save({ status: "draft", url: link });
  } catch (e) {
    save({
      status: stage === "checking" ? "blocked" : "unknown",
      reason:
        e instanceof PublicError
          ? e.message
          : stage === "checking"
            ? "PREFLIGHT"
            : "REMOTE",
    });
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
