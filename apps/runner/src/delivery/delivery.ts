import { digest } from "@workhub/agent/workflow";
import type { DraftAdapter, RemoteDraft } from "@workhub/providers/drafts";
import { draftAdapter } from "@workhub/providers/drafts";
import type { Platform } from "@workhub/providers";
import { check, PublicError } from "@workhub/providers";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireVerified } from "../verification/acceptance.ts";
import { commitIdentity } from "./commit-identity.ts";
import { checkMessage, commitMessage } from "./commit-message.ts";
import type { RunExecutor } from "../execution/engine.mts";
import { safe } from "../reports/history.ts";
import type { Delivery, Publication, StoredRun } from "../run.types.ts";
import type { LocalRunner } from "../execution/runner.ts";
import { branchFor } from "./task-branch.ts";

import {
  type Target,
  gitClient,
  prepareCommit,
  pushDraftBranch,
  remoteFor,
} from "./draft-git.ts";
export { prepareCommit, pushDraftBranch } from "./draft-git.ts";
interface Reader {
  get(key: string): unknown;
}
interface RemoteService extends Reader {
  root: string;
  runner: Pick<LocalRunner, "platform" | "preview">;
}
interface DraftIdentity {
  branch: string;
  issue: { repo: string };
  publication: { branch: string; previous?: string };
  account: { login: string };
  previousRun?: string;
  base: string;
}
interface Description {
  id: string;
  issue: { number: number };
  branch: string;
  publication: { branch: string; title: string };
  base: string;
  scope: string;
  acceptancePlan: { expected: string }[];
}

export function publicationFor(
  issue: { number: number; title?: string },
  config:
    | { scope?: string; delivery?: Omit<Publication, "branch"> }
    | undefined,
  plan: ReturnType<typeof import("../verification/acceptance.ts").planFor>,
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
  const { type } = branchFor(issue, config.delivery);
  const message = commitMessage(title, type);
  return {
    suffix: config.delivery.suffix,
    ...branchFor(issue, { ...config.delivery, title: message, type }),
    files,
    title: message,
  };
}
function descriptionFor(r: Description, commit: string) {
  const { issue } = r;
  const quote = (str: string) => str.replace(/[\\*`_[\]~|]/g, "\\$&");
  const description = [
    "Related to #" + issue.number,
    quote(r.scope),
    "## Acceptance",
    ...r.acceptancePlan.map((row) => "- [x] " + quote(row.expected)),
    "Local checks and independent review passed on the submitted tree. Remote CI and maintainer review are pending.",
    "Base `" + r.base + "` · Head `" + commit + "` · Run `" + r.id + "`",
  ].join("\n\n");
  return description;
}
export function requestFor<
  T extends Description & { account: { provider: string } },
>(r: T, commit: string) {
  return draftAdapter(r.account.provider).create(r, descriptionFor(r, commit));
}
export function checkDraft(
  r: DraftIdentity,
  item: RemoteDraft,
  adapter: DraftAdapter,
  head: string,
  url = r.publication.previous,
) {
  const data = adapter.read(item, r.issue.repo);
  check(
    data.draft &&
      data.open &&
      data.repo === r.issue.repo &&
      data.url === url &&
      data.target === r.branch &&
      data.source === r.publication.branch &&
      data.head === head &&
      data.author === r.account.login,
    "STALE",
  );
  return data;
}
function checkPrevious(
  service: Reader,
  r: DraftIdentity,
  item: RemoteDraft,
  adapter: DraftAdapter,
  head: string,
) {
  const prior = service.get("run:" + r.previousRun) as Description & {
    delivery: Delivery;
  };
  check(
    prior?.delivery?.url === r.publication.previous &&
      prior.delivery.commit === r.base,
    "STALE",
  );
  const data = checkDraft(r, item, adapter, head);
  check(
    data.title === adapter.create(prior, "").title &&
      data.description === descriptionFor(prior, r.base),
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
  const adapter = draftAdapter(account.provider);
  const endpoint = project + adapter.collection;
  const [fresh, base, existing] = await Promise.all([
    platform.one(issue.repo, issue.number),
    service.runner.preview(account, issue),
    platform.api(endpoint + adapter.filter(issue.repo, p.branch)),
  ]);
  check(Array.isArray(existing), "ACCESS");
  if (p.previous) {
    check(existing.length === 1, "STALE");
    checkPrevious(service, r, existing[0], adapter, r.base);
  } else check(!existing.length, "EXISTS");
  check(
    !fresh.closed &&
      fresh.title === issue.title &&
      fresh.body === issue.body &&
      base.branch === r.branch &&
      base.base === (r.targetBase ?? r.base),
    "STALE",
  );
  return { endpoint, adapter, platform: platform as Required<typeof platform> };
}
export async function preflight(service: RemoteService, r: Target) {
  await checkMessage(r.publication.title);
  check(r.publication.branch !== r.branch, "STALE");
  const remote = await ensureRemote(service, r);
  const { platform, adapter } = remote;
  const project = await platform.api(platform.path(r.issue.repo));
  check(!project.archived && adapter.writable(project), "DRAFT_PERMISSION");
  const git = gitClient(r, service.root);
  checkBranch(
    r,
    await git("ls-remote", remoteFor(r), "refs/heads/" + r.publication.branch),
  );
  return remote;
}
export async function writeDraft(
  service: Reader,
  r: DraftIdentity &
    Description & { account: { host: string; provider: string } },
  commit: string,
  {
    adapter,
    platform,
    endpoint,
  }: {
    adapter: DraftAdapter;
    platform: { account(): Promise<unknown>; api: Platform["api"] };
    endpoint: string;
  },
) {
  await checkMessage(r.publication.title);
  const fields = requestFor(r, commit);
  const previous = r.publication.previous;
  const prefix =
    "https://" + r.account.host + "/" + r.issue.repo + adapter.webPath;
  let mutation = { method: "POST", fields };
  if (previous) {
    const number = previous.split("/").at(-1);
    check(
      /^[1-9]\d*$/.test(number ?? "") && previous === prefix + number,
      "STALE",
    );
    endpoint += "/" + number;
    checkPrevious(service, r, await platform.api(endpoint), adapter, commit);
    mutation = adapter.update(fields);
  }
  check(
    digest(service.get("account")) === digest(r.account) &&
      digest(await platform.account()) === digest(r.account),
    "AUTH",
  );
  const result = adapter.read(
    await platform.api(endpoint, mutation),
    r.issue.repo,
  );
  const url = prefix + result.number;
  check(
    Number.isSafeInteger(result.number) &&
      result.number !== undefined &&
      result.number > 0 &&
      (!previous || previous === url) &&
      result.url === url,
    "REMOTE",
  );
  // Never retry a mutation when its result is uncertain. Independently read back the draft.
  const item = await platform.api(
    previous ? endpoint : endpoint + "/" + result.number,
  );
  const read = checkDraft(r, item, adapter, commit, url);
  check(
    read.title === fields.title &&
      read.number === result.number &&
      read.description === descriptionFor(r, commit),
    "REMOTE",
  );
  return url;
}
// The remote may move between preview and push. The lease must match the
// recorded parent, and a continuation must be a direct child of that parent.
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
    const identity = await commitIdentity(r.account, remote.platform);
    const commit = await prepareCommit(r, identity, git);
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
