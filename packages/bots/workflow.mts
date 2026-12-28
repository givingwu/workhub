import { z } from "zod";
import { PlannedCheck } from "@workhub/contracts/contracts.mts";
import { policy } from "@workhub/contracts/tools.mts";
import { check } from "@workhub/contracts/errors.ts";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
export const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const defaults = {
  research: "Find the root cause using repository evidence.",
  fix: "Implement the smallest scoped fix using write_file. Do not change unrelated files.",
  review: [
    "独立复核实际差异和检查结果，逐项对照 Issue 的验收条件。",
    "引用证据：标明相关文件、行号或检查记录，区分已验证的结果和推测。证据不足时说明缺口。",
    "回归分析：检查受影响的调用方、边界条件和原有行为。发现问题时给出复现步骤，并列出未覆盖的场景。",
  ].join("\n"),
};
export const builtins = {
  research: "bot-001",
  fix: "bot-002",
  review: "bot-003",
};
type Role = keyof typeof builtins;
type Preview = {
  flowRuntime?: "codex" | "claude" | "qoder";
  runtime?: string;
  issue: { url: string; repo: string; title?: string; body?: string };
  account: { login: string; host: string; provider: string };
  bots: Record<Role, string>;
  additional?: Array<{
    role: Role;
    name: string;
    instructions: string;
    version: number;
    id: string;
    runtime: "codex" | "claude";
    skills: string[];
    mcp: string[];
  }>;
  selected?: Partial<
    Record<
      Role,
      {
        id: string;
        runtime: "codex" | "claude";
        skills: string[];
        mcp: string[];
      }
    >
  >;
  names?: Partial<Record<Role, string>>;
  versions?: Partial<Record<Role, number>>;
  criteria: string[];
  branch: string;
  publishDraft?: boolean;
  publication?: { branch: string; previous?: string };
  notes?: string;
  lang?: string;
};
const agent = (
  id: Role,
  purpose: string,
  write: boolean,
  name?: string,
  version = 1,
  bot?: NonNullable<Preview["selected"]>[Role],
) => ({
  id: bot?.id ?? builtins[id],
  role: id,
  name: name || id[0].toUpperCase() + id.slice(1) + " Bot",
  purpose,
  version,
  tools: [],
  allowlist: [],
  context: write ? "isolated" : "read-only",
  timeout: policy.timeoutMinutes,
  writes: write ? ("worktree" as const) : ("none" as const),
  skills: (bot?.skills ?? []).map((id) => ({
    id,
    name: id,
    description:
      id === "evidence"
        ? "Cite paths, observed behavior and concrete evidence. Separate unverified assumptions."
        : "Check edge cases and identify regressions. Report uncovered cases.",
  })),
  mcpBindings: bot?.mcp.length ? [{ serverId: "workhub", tools: bot.mcp }] : [],
  runtime: bot?.runtime ?? "codex",
});
const checkPlan = z.object({
  // Explicit issue scope replaces the default expansion, including an empty list.
  additionalBotIds: z.array(z.string().min(1)).max(37).optional(),
  steps: z
    .array(z.array(z.string().trim().min(1).max(600)).min(1).max(30))
    .max(30)
    .optional(),
  scope: z.string().trim().min(1).max(600).optional(),
  delivery: z
    .object({
      title: z.string().trim().min(1).max(150),
      files: z.array(z.string().min(1)).min(1).max(100),
    })
    .optional(),
  criteria: z.array(z.string()),
  checks: z.array(PlannedCheck),
});
export function configuration(root: string, issue: { url: string }) {
  const file = join(root, "checks.json");
  if (!existsSync(file)) return;
  try {
    const data = JSON.parse(readFileSync(file, "utf8"))[issue.url];
    return data === undefined ? undefined : checkPlan.parse(data);
  } catch {
    check(false, "WORKFLOW");
  }
}
export function draft(p: Preview, root: string | null) {
  const { issue, account, bots, criteria } = p;
  const config = root ? configuration(root, issue) : undefined;
  const checks =
    config && digest(config.criteria) === digest(criteria) ? config.checks : [];
  const agents = (Object.keys(builtins) as Role[]).map((role) =>
    agent(
      role,
      bots[role],
      role === "fix",
      p.names?.[role],
      p.versions?.[role],
      p.selected?.[role],
    ),
  );
  for (const b of p.additional ?? [])
    agents.push(
      agent(b.role, b.instructions, b.role === "fix", b.name, b.version, b),
    );
  const workflow = {
    id:
      "autonomous-" +
      digest([agents, policy, p.flowRuntime ?? "codex"]).slice(0, 20),
    schemaVersion: 2,
    name: "FlowAgent",
    revision: 1,
    executionMode: "react" as const,
    flowRuntime: p.flowRuntime ?? "codex",
    ...(p.flowRuntime === "qoder" ? { cloudTarget: p.runtime } : {}),
    maxAssignments: policy.maxAssignments,
    agents,
    steps: [],
  };
  const project = {
    id: "repo-" + digest([account.host, issue.repo]).slice(0, 20),
    name: issue.repo,
    source: {
      kind: "remote",
      provider: account.provider.toLowerCase(),
      remoteUrl: "https://" + account.host + "/" + issue.repo + ".git",
      defaultRef:
        "refs/heads/" +
        (p.publication?.previous ? p.publication.branch : p.branch),
    },
  };
  return {
    project,
    workflow,
    task: JSON.stringify({
      url: issue.url,
      title: issue.title,
      description: issue.body,
      ...(p.publishDraft ? { baselineRequired: true } : {}),
      instructions: p.notes,
      language: p.lang,
    }),
    userId: account.login,
    criteria: criteria.map((description, i) => ({
      id: "AC-" + (i + 1),
      description,
      required: true,
      methods: checks.some((c) => c.criterionIds.includes("AC-" + (i + 1)))
        ? ["command"]
        : ["manual"],
    })),
    checks,
  };
}
