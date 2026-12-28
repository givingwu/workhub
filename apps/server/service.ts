import type { Account } from "@workhub/runner/run.types.ts";
import type { Action, Input } from "@workhub/contracts/api.mts";
type RequestArgs =
  | { [K in Action]: [K, Input<K>, AbortSignal?] }[Action]
  | ["events", object, AbortSignal?];
import {
  settings,
  saveSettings,
  catalog,
  describe,
} from "@workhub/bots/capabilities.ts";

import {
  accounts,
  remember,
  openFolder,
  localProjects,
  detectTools,
} from "./workspaces.ts";
import { FlowService, active } from "@workhub/runner/flow.ts";
import { digest } from "@workhub/bots/workflow.mts";
import { check, parseLink } from "@workhub/providers/platform.ts";
import { instances, normalizeHost } from "@workhub/providers/gitlab.ts";
import { LocalRunner } from "@workhub/runner/runner.ts";
import { runnerClient, localTransport } from "@workhub/runner/transport.ts";
import { Demo, DemoStore } from "./demo.ts";
export function createDispatch(
  engine: FlowService | DemoStore,
  adapter: LocalRunner,
) {
  const live = engine instanceof FlowService ? engine : undefined;
  const demo = !live;
  const runner = runnerClient(adapter.id, localTransport(adapter, engine));
  const flow = runner.flow;
  const verifying = new Map<
    string,
    ReturnType<ReturnType<typeof runner.platform>["account"]>
  >();
  function identity(
    platform: ReturnType<typeof runner.platform>,
    owner: unknown,
  ) {
    const key = digest(owner);
    if (!verifying.has(key))
      verifying.set(
        key,
        platform.account(true).finally(() => verifying.delete(key)),
      );
    return verifying.get(key)!;
  }
  const equal = (a: unknown, b: unknown) => digest(a) === digest(b);
  async function dispatch(
    action: Action | "events",
    b: object,
    signal?: AbortSignal,
  ) {
    const original = engine.get("account");
    const data = await api(...([action, b, signal] as RequestArgs));
    if (!["connect", "disconnect", "folder", "switchAccount"].includes(action))
      check(equal(original, engine.get("account")), "AUTH");
    if (action === "session" && data && "account" in data && data.account)
      return { ...data, owner: digest(data.account) };
    return data;
  }
  async function api(...[action, b]: RequestArgs) {
    const account = engine.get("account") as Account | null;
    const runs = () => engine.runs().filter((r) => equal(r.account, account));
    function canLeave() {
      check(equal(account, engine.get("account")), "AUTH");
      check(
        !live?.deliveries.size && !live?.locks.size && !runs().some(active),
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
      const target = accounts(engine).find(
        (item) => item.key === b.key,
      )?.account;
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
      if (
        adapter instanceof Demo &&
        engine instanceof DemoStore &&
        !engine.runs().some((r) => equal(a, r.account))
      )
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
    const { avatarUrl, ...currentAccount } = platform
      ? await identity(platform, account)
      : { ...account, avatarUrl: undefined };
    check(
      equal(account, currentAccount) && equal(account, engine.get("account")),
      "AUTH",
    );
    // The internal SSE subscription needs identity only, even on reconnect.
    if (action === "events") return { account };
    if (action !== "session")
      check("owner" in b && b.owner === digest(account), "AUTH");
    if (
      action === "session" ||
      action === "bots" ||
      action === "capabilities" ||
      action === "flowRuntime"
    ) {
      const [info, claude, detected] = await Promise.all([
        demo
          ? runner.runtime().then((version) => ({ version, reason: null }))
          : adapter.inspect(),
        demo
          ? { version: "Claude · demo", reason: undefined }
          : adapter.inspect("claude"),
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
    if (action === "projects" || action === "list") {
      check(Number.isSafeInteger(b.page) && b.page > 0 && b.page < 10000);
      check(platform, "ACCESS");
      if (action === "projects") return platform.projects(b.page);
      return platform.list(b.repo, b.page, b.mine ? account.login : undefined);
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
    check(platform, "ACCESS");
    const issue = await platform.one(b.repo, b.number);
    check(equal(account, engine.get("account")), "AUTH");
    const history = runs().filter((r) => r.issue.url === issue.url);
    if (action === "issue")
      return {
        issue,
        suggested: live?.suggestions(issue),
        additionalBotIds: live?.additionalBotIds(issue, account),
        history: demo
          ? history
          : await Promise.all(
              history.map((r) => ("flowId" in r ? flow.detail(r) : r)),
            ),
      };
    if (action === "preview") {
      check(
        !history.some((r) => active(r) || live?.deliveries.has(r.id)),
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
    await flow.action(r, action, "token" in b ? b.token : undefined, b);
    return {};
  }

  return dispatch;
}
