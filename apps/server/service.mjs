import {
  settings,
  saveSettings,
  catalog,
  describe,
} from "@workhub/bots/capabilities.mjs";

import {
  accounts,
  remember,
  restoreAccounts,
  openFolder,
  localProjects,
  detectTools,
} from "./workspaces.mjs";
import { mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";

import { FlowService, active } from "@workhub/runner/flow.mjs";
import { digest } from "@workhub/bots/workflow.mts";
import { check, parseLink } from "@workhub/providers/platform.mjs";
import { instances, normalizeHost } from "@workhub/providers/gitlab.mjs";
import { LocalRunner } from "@workhub/runner/runner.mjs";
import { runnerClient, localTransport } from "@workhub/runner/transport.mjs";
import { Demo, DemoStore } from "./demo.mjs";
process.umask(0o077);
const demo = process.argv.includes("--demo");
const root = resolve(process.env.WORKHUB_HOME || join(homedir(), ".workhub"));
export const port = Number(process.env.PORT || (demo ? 4318 : 4317));
const adapter = demo ? new Demo(root) : new LocalRunner(root);

if (!demo) mkdirSync(root, { recursive: true });
export const engine = demo ? new DemoStore() : new FlowService(root, adapter);
if (!demo) restoreAccounts(engine.db);
const runner = runnerClient(adapter.id, localTransport(adapter, engine));
const flow = runner.flow;
const verifying = new Map();
function identity(platform, owner) {
  const key = digest(owner);
  if (!verifying.has(key))
    verifying.set(
      key,
      platform.account(true).finally(() => verifying.delete(key)),
    );
  return verifying.get(key);
}
const equal = (a, b) => digest(a) === digest(b);
export async function dispatch(action, b) {
  const original = engine.get("account");
  const data = await api(action, b);
  if (!["connect", "disconnect", "folder", "switchAccount"].includes(action))
    check(equal(original, engine.get("account")), "AUTH");
  if (action === "session" && data.account) data.owner = digest(data.account);
  return data;
}
async function api(action, b) {
  const account = engine.get("account");
  const runs = () => engine.runs().filter((r) => equal(r.account, account));
  function canLeave() {
    check(equal(account, engine.get("account")), "AUTH");
    check(
      !engine.deliveries?.size && !engine.locks?.size && !runs().some(active),
      "ACTIVE",
    );
  }
  if (action === "folder") {
    check(!account, "AUTH");
    const a = await openFolder(engine, demo);
    if (!a) return { opened: false };
    canLeave();
    remember(engine, a);
    engine.put("account", a);
    return { opened: true };
  }
  if (action === "switchAccount") {
    check(account ? b.owner === digest(account) : !b.owner, "AUTH");
    canLeave();
    const target = accounts(engine).find((item) => item.key === b.key)?.account;
    check(target, "AUTH");
    if (target.provider !== "Local") {
      const verified = await runner
        .platform(target.provider, target.host)
        .account();
      check(equal(target, verified), "ACCOUNT_MISMATCH");
    }
    canLeave();
    engine.previews.clear();
    remember(engine, target);
    engine.put("account", target);
    return {};
  }
  if (action === "disconnect") {
    canLeave();
    if (account) remember(engine, account);
    engine.put("account", null);
    engine.previews.clear();
    return {};
  }
  if (action === "connect") {
    check(!account, "AUTH");
    const host = normalizeHost(
      b.host ?? (b.provider === "GitLab" ? "gitlab.com" : "github.com"),
    );
    const a = await runner.platform(b.provider, host).account();
    check(!engine.get("account"), "AUTH");
    remember(engine, a);
    engine.put("account", a);
    if (demo && !engine.runs().some((r) => equal(a, r.account)))
      await adapter.seed(engine, a);
    return { account: a };
  }
  if (!account) {
    check(action === "session", "AUTH");
    return {
      demo,
      accounts: accounts(engine),
      gitlabHosts: demo ? [] : await instances(),
    };
  }
  const local = account.provider === "Local";
  const platform = local
    ? null
    : runner.platform(account.provider, account.host);
  // Only stable account fields participate in ownership checks.
  const { avatarUrl, ...currentAccount } = local
    ? account
    : await identity(platform, account);
  check(
    equal(account, currentAccount) && equal(account, engine.get("account")),
    "AUTH",
  );
  // The internal SSE subscription needs identity only, even on reconnect.
  if (action === "events") return { account };
  if (action !== "session") check(b.owner === digest(account), "AUTH");
  if (["session", "bots", "capabilities", "flowRuntime"].includes(action)) {
    const [info, claude, detected] = await Promise.all([
      demo
        ? runner.runtime().then((version) => ({ version, reason: null }))
        : adapter.inspect(),
      demo ? { version: "Claude · demo" } : adapter.inspect("claude"),
      demo ? [] : detectTools(),
    ]);
    const qoder = demo
      ? { version: "Qoder Cloud Agents · demo", reason: null }
      : (action === "flowRuntime"
            ? b.kind
            : settings(engine, account).flowRuntime) === "qoder"
        ? await adapter.inspect("qoder")
        : { version: "", reason: null };
    const runtimes = { codex: info, claude, qoder };
    check(equal(account, engine.get("account")), "AUTH");
    if (action === "flowRuntime") {
      check(!runtimes[b.kind].reason, runtimes[b.kind].reason);
      engine.put("flowRuntime:" + digest(account), b.kind);
    }
    const config =
      action === "bots"
        ? saveSettings(engine, account, b)
        : settings(engine, account);
    return {
      account,
      avatarUrl,
      demo,
      ...config,
      runtime: runtimes[config.flowRuntime].version,
      runtimes,
      detected,
      accounts: accounts(engine),
      roster: config.editor.entries.map((b) => describe(b, runtimes)),
      candidates: catalog(config, info.version, info.reason, runtimes),
    };
  }
  if (local) {
    if (action === "projects")
      return b.page === 1 ? localProjects(engine, account, demo) : [];
    if (action === "states") return [];
    if (action === "list") return { issues: [], more: false };
    check(false, "ACCESS");
  }
  if (action === "resolve") return parseLink(account, b.url);
  if (["projects", "list"].includes(action)) {
    check(Number.isSafeInteger(b.page) && b.page > 0 && b.page < 10000);
    if (action === "projects") return platform.projects(b.page);
    return platform.list(b.repo, b.page, b.mine ? account.login : null);
  }
  if (action === "states")
    return runs().map(({ id, issue, status, started, seen, step }) => ({
      id,
      repo: issue.repo,
      number: issue.number,
      status,
      started,
      seen,
      step,
    }));
  const issue = await platform.one(b.repo, b.number);
  check(equal(account, engine.get("account")), "AUTH");
  const history = runs().filter((r) => r.issue.url === issue.url);
  if (action === "issue")
    return {
      issue,
      suggested: engine.suggestions?.(issue),
      additionalBotIds: engine.additionalBotIds?.(issue, account),
      history: demo
        ? history
        : await Promise.all(history.map((r) => flow.detail(r))),
    };
  if (action === "preview") {
    check(
      !history.some((r) => active(r) || engine.deliveries?.has(r.id)),
      "ACTIVE",
    );
    return flow.preview(account, issue, {
      criteria: b.criteria,
      notes: b.notes,
      publishDraft: !demo && b.publishDraft === true,
      lang: b.lang,
    });
  }
  if (action === "start") {
    const old = history.find((r) => r.id === b.id);
    if (old) return old;
    check(engine.previews.get(b.id)?.issue.url === issue.url, "STALE");
    return flow.start(account, b.id, issue);
  }
  const r = history.find((r) => r.id === b.id);
  check(r, "ACCESS");
  await flow.action(r, action, b.token, b);
  return {};
}
