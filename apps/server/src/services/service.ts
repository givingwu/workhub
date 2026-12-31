import { automaticStarts } from "./automatic-start.ts";
import type { MonitorRequest } from "@workhub/contracts/browser";
import { discover, pstackCatalog } from "@workhub/agent/bots";
import { digest } from "@workhub/agent/workflow";
import type { Action, Input } from "@workhub/contracts/api";
import { instances, normalizeHost } from "@workhub/providers/gitlab";
import { check, parseLink } from "@workhub/providers";
import { FlowService, active } from "@workhub/runner/flow";
import { evidenceMetrics } from "@workhub/runner/metrics";
import type { Account } from "@workhub/runner/types";
import { LocalRunner, assistBot } from "@workhub/runner";
import { localTransport, runnerClient } from "@workhub/runner/transport";
import { Demo, DemoStore } from "../demo/demo.ts";
import { loadProfile } from "./profile.ts";
import { accounts, localProjects, openFolder, remember } from "./workspaces.ts";

type RequestArgs =
  | { [K in Action]: [K, Input<K>, AbortSignal?] }[Action]
  | ["monitor", MonitorRequest, AbortSignal?]
  | ["events", object, AbortSignal?];

export function createDispatch(
  engine: FlowService | DemoStore,
  adapter: LocalRunner,
) {
  const live = engine instanceof FlowService ? engine : undefined;
  const demo = !live;
  const runner = runnerClient(adapter.id, localTransport(adapter, engine));
  const flow = runner.flow;
  const starts = automaticStarts(engine);
  const planning = new Set<string>();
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
    action: Action | "events" | "monitor",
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
  async function api(...[action, b, signal]: RequestArgs) {
    const account = engine.get("account") as Account | null;
    const runs = () => engine.runs().filter((r) => equal(r.account, account));
    function canLeave() {
      check(equal(account, engine.get("account")), "AUTH");
      check(
        !planning.size &&
          !live?.deliveries.size &&
          !live?.locks.size &&
          !runs().some(active),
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
    if (action === "monitor") {
      check(live && platform, "ACCESS");
      const requested = await Promise.all(
        [...new Set(b.ids)].map(async (id) => {
          const run = live.get("run:" + id);
          check(
            run?.id === id && run.flowId && equal(run.account, account),
            "ACCESS",
          );
          const issue = await platform.one(run.issue.repo, run.issue.number);
          check(issue.url === run.issue.url, "ACCESS");
          return { id, flowId: run.flowId, cursor: 0 };
        }),
      );
      return () => {
        if (!equal(account, engine.get("account"))) return null;
        return requested.flatMap((item) => {
          const frames = live.flow.monitor.since(item.flowId, item.cursor);
          item.cursor = frames.at(-1)?.seq ?? item.cursor;
          return frames.map((frame) => ({ ...frame, id: item.id }));
        });
      };
    }
    if (action === "cloudModels") {
      if (demo) {
        check(!b.add && !b.remove, "CLOUD_CONFIG");
        return { models: [], selected: "codex" };
      }
      check(!(b.add && b.remove), "INVALID");
      const key = "flowRuntime:" + b.owner;
      if (b.remove)
        check(
          engine.get(key) !== b.remove &&
            !live?.runs().some((r) => r.flowRuntime === b.remove && active(r)),
          "ACTIVE",
        );
      const models = await adapter.cloudModels(b, () =>
        equal(account, engine.get("account")),
      );
      return { models, selected: engine.get(key) ?? "codex" };
    }
    if (action === "extensions") {
      if (demo)
        return {
          skills: pstackCatalog(),
          servers: [
            {
              id: "workhub",
              name: "workhub",
              source: "Workhub",
              reason: "",
              description: "Runner",
              tools: ["node_version"],
            },
          ],
        };
      return discover(b.runtime);
    }
    if (action === "assist") {
      check(!demo, "BOT_MODEL");
      const { owner: _owner, ...input } = b;
      return assistBot(input, signal);
    }
    if (
      action === "session" ||
      action === "bots" ||
      action === "capabilities" ||
      action === "flowRuntime"
    ) {
      return loadProfile(
        engine,
        adapter,
        runner,
        account,
        avatarUrl,
        demo,
        action === "bots"
          ? { kind: action, input: b }
          : action === "flowRuntime"
            ? { kind: action, input: b }
            : undefined,
      );
    }
    if (local) {
      if (action === "projects")
        return b.page === 1 ? localProjects(engine, account, demo) : [];
      if (action === "states") return [];
      if (action === "list") return { issues: [], more: false };
      check(action === "metrics", "ACCESS");
    }
    if (action === "resolve") return parseLink(account, b.url);
    if (action === "projects" || action === "list") {
      check(Number.isSafeInteger(b.page) && b.page > 0 && b.page < 10000);
      check(platform, "ACCESS");
      if (action === "projects") return platform.projects(b.page);
      return platform.list(b.repo, b.page, b.mine ? account.login : undefined);
    }
    if (action === "metrics") return evidenceMetrics(live, runs());
    if (action === "states")
      return runs().map((run) => {
        const { id, issue, status, started, seen, step } = run;
        return {
          assignedBot: demo
            ? run.plan?.candidates?.find((bot) => bot.role === step)?.name
            : "assignedBot" in run
              ? run.assignedBot
              : undefined,
          botPath:
            "botPath" in run
              ? run.botPath
              : demo && "events" in run
                ? run.events.flatMap((e) => {
                    const name = run.plan?.candidates?.find(
                      (bot) => bot.role === e.step,
                    )?.name;
                    return name ? [name] : [];
                  })
                : undefined,
          id,
          repo: issue.repo,
          number: issue.number,
          status,
          started,
          seen,
          step,
        };
      });
    check(platform, "ACCESS");
    const issue = await platform.one(b.repo, b.number);
    check(equal(account, engine.get("account")), "AUTH");
    const history = runs().filter((r) => r.issue.url === issue.url);
    if (action === "issue")
      return {
        issue,
        suggested: live?.suggestions(issue),
        localBrowser: live?.localBrowser(issue),
        additionalBotIds: live?.additionalBotIds(issue, account),
        history: demo
          ? history
          : await Promise.all(
              history.map((r) => ("flowId" in r ? flow.detail(r) : r)),
            ),
      };
    if (action === "startStatus") {
      const { receipt, planning } = starts.lookup(b);
      return { planning, run: history.find((r) => r.id === receipt?.runId) };
    }
    if (action === "autostart") {
      check(
        !demo && b.authorizeDraft === true && b.notes.length <= 5000,
        "ACCESS",
      );
      return starts.start(
        b,
        (id) => history.find((r) => r.id === id),
        async (bind) => {
          check(
            !planning.has(issue.url) &&
              !history.some((r) => active(r) || live?.deliveries.has(r.id)),
            "ACTIVE",
          );
          planning.add(issue.url);
          try {
            const preview = await flow.preview(account, issue, {
              criteria: [issue.title],
              notes: b.notes,
              lang: b.lang,
              publishDraft: true,
              autoFix: true,
              autoPlan: true,
            });
            check(equal(account, engine.get("account")), "AUTH");
            bind(preview.id);
            return await flow.start(account, preview.id, issue);
          } finally {
            planning.delete(issue.url);
          }
        },
      );
    }
    if (action === "preview") {
      check(
        !planning.has(issue.url) &&
          !history.some((r) => active(r) || live?.deliveries.has(r.id)),
        "ACTIVE",
      );
      return flow.preview(account, issue, {
        criteria: b.criteria,
        notes: b.notes,
        publishDraft: !demo && b.publishDraft === true,
        autoFix: !demo && b.publishDraft === true && b.autoFix === true,
        lang: b.lang,
      });
    }
    if (action === "start") {
      const old = history.find((r) => r.id === b.id);
      if (old) return old;
      check(!planning.has(issue.url), "ACTIVE");
      check(engine.previews.get(b.id)?.issue.url === issue.url, "STALE");
      return flow.start(account, b.id, issue);
    }
    const r = history.find((r) => r.id === b.id);
    check(r, "ACCESS");
    if (action === "visualReport") {
      check(live && "flowId" in r, "ACCESS");
      return { html: await live.visualReport(r) };
    }
    const token = "token" in b ? b.token : undefined;
    await flow.action(r, action, token, b);
    return {};
  }

  return dispatch;
}
