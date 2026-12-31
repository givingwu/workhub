import { frozenPlan, settings } from "@workhub/agent/bots";
import { digest } from "@workhub/agent/workflow";
import { configuration, draft } from "../verification/plan.ts";
import { policy } from "@workhub/contracts/tools";
import { check } from "@workhub/providers";
import { randomUUID } from "node:crypto";
import { planFor } from "../verification/acceptance.ts";
import { generatePlan } from "../verification/automatic-plan.mts";
import { preflight, publicationFor } from "../delivery/delivery.ts";
import type { Account, Issue, Preview, PreviewOptions } from "../run.types.ts";
import { continueBranch } from "../delivery/task-branch.ts";

import type { FlowService } from "./flow.ts";
import { same } from "./same.ts";
type PreviewService = Pick<
  FlowService,
  | "get"
  | "put"
  | "root"
  | "runner"
  | "poolIds"
  | "dependencies"
  | "previews"
  | "flow"
  | "db"
>;
export async function createPreview(
  service: PreviewService,
  account: Account,
  issue: Issue,
  {
    criteria,
    notes,
    lang,
    publishDraft = false,
    autoFix = false,
    autoPlan = false,
  }: PreviewOptions & { autoPlan?: boolean },
) {
  check(!issue.closed, "CLOSED");
  check(
    Array.isArray(criteria) &&
      criteria.length > 0 &&
      criteria.length <= 30 &&
      criteria.every(
        (s) => typeof s === "string" && s.trim() && s.length <= 1000,
      ) &&
      typeof notes === "string" &&
      notes.length <= 5000,
    "CRITERIA",
  );
  const config = settings(service, account);
  const additionalIds = service.poolIds(issue, config);
  const used = new Set(Object.values(config.selected).map((b) => b?.id));
  const additional = additionalIds.map((id) => {
    const bot = config.editor.entries.find((b) => b.id === id);
    check(bot?.enabled && !used.has(id), "BOT_POOL");
    used.add(id);
    return bot;
  });
  const runtimes = await service.dependencies({ ...config, additional });
  const scope = await service.runner.preview(
    account,
    issue,
    config.flowRuntime,
  );
  check(scope.runtime, "BOT");
  check(scope.branch && scope.base, "GIT");
  const p: Preview = {
    id: randomUUID(),
    account,
    issue,
    criteria,
    notes,
    lang: lang === "en" ? "en" : "zh",
    publishDraft,
    autoFix: publishDraft && autoFix === true,
    workflow: "FlowAgent · ReAct",
    runner: service.runner.id,
    flowRuntime: config.flowRuntime,
    coordinator: config.coordinator,
    bots: config.bots,
    names: config.names,
    versions: config.versions,
    selected: config.selected,
    additional,
    catalogRevision: config.editor.revision,
    runtimes,
    budget: policy.maxAssignments,
    ...scope,
  };
  for (const [key, v] of service.previews)
    if (v.expires < Date.now()) service.previews.delete(key);
  let input = draft(p, service.root);
  const local = configuration(service.root, issue);
  const policyDigest = digest(local ?? null);
  if (autoPlan) {
    check(p.autoFix && !local, "STALE");
    const pinned = await service.flow.repository.preview(input.project);
    check(pinned.baseCommit === p.base, "STALE");
    p.generated = await generatePlan({
      ...pinned,
      issue,
      runtime:
        config.flowRuntime !== "codex" && config.flowRuntime !== "claude"
          ? (config.selected.fix?.runtime ?? "codex")
          : config.flowRuntime,
      lang: p.lang ?? "en",
      notes,
    });
    criteria = p.criteria = p.generated.criteria;
    input = draft(p, service.root);
  }
  const cfg = p.generated ?? local;
  p.scope = cfg && same(criteria, cfg.criteria) ? cfg.scope : undefined;
  const acceptancePlan = planFor(service.root, issue, criteria, input.checks);
  if (p.generated) {
    const plan = p.generated;
    acceptancePlan.forEach((row, index) => (row.steps = plan.steps[index]));
  }
  if (publishDraft) {
    p.publication = publicationFor(issue, cfg, acceptancePlan);
    const previous = service.db
      .runs()
      .find(
        (old) =>
          same(old.account, account) &&
          old.issue.url === issue.url &&
          old.branch === p.branch &&
          old.delivery?.status === "draft" &&
          old.publication &&
          old.publication.suffix === p.publication?.suffix,
      );
    if (previous) {
      check(!autoPlan, "EXISTS");
      check((previous.targetBase ?? previous.base) === p.base, "STALE");
      check(previous.publication, "STALE");
      p.publication = continueBranch(
        issue.number,
        p.publication,
        previous.publication,
      );
      p.targetBase = p.base;
      check(previous.delivery?.commit && previous.delivery.url, "STALE");
      p.base = previous.delivery.commit;
      p.publication.previous = previous.delivery.url;
      p.previousRun = previous.id;
    }
    if (p.autoFix || previous) {
      input = draft(p, service.root);
      p.budget = input.workflow.maxAssignments ?? p.budget;
    }
    await preflight(service, { ...p, publication: p.publication });
  }
  const preview = await service.flow.preview(input).catch((error) => {
    if (/git operation|fetch|clone|repository/i.test(error.message))
      check(false, "GIT");
    if (/MCP/i.test(error.message)) check(false, "BOT_MCP");
    check(false, "WORKFLOW");
  });
  check(preview.baseCommit === p.base, "STALE");
  const record = {
    ...p,
    policyDigest,
    acceptancePlan,
    plan: frozenPlan(input.workflow, {
      ...runtimes,
      [p.flowRuntime]: { version: p.runtime },
    }),
    expires: preview.expiresAt,
    checks: input.checks,
  };
  service.previews.set(p.id, {
    ...record,
    input,
    preflightToken: preview.preflightToken,
  });
  return record;
}
