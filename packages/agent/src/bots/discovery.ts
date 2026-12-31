import type { McpDef } from "@workhub/contracts";
import type { Output } from "@workhub/contracts/api";
import { PublicError } from "@workhub/contracts/errors";
import { homedir } from "node:os";
import { join, isAbsolute, basename } from "node:path";
import {
  existsSync,
  realpathSync,
  lstatSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { parse as toml } from "smol-toml";
import { parse as yaml } from "yaml";
import { check } from "@workhub/contracts/errors";
import {
  pstackDigest,
  pstackNames,
  pstackVersion,
  readPstack,
} from "@workhub/contracts/pstack";
import { createHash } from "node:crypto";

type Directory = Output<"extensions">;
type Selection = { skills: string[]; runtime: string };
type Candidate = Directory["skills"][number] & { content: string };
type Server = Directory["servers"][number] & { spec?: McpDef };
type Config = {
  enabled?: boolean;
  disabled?: boolean;
  command?: string;
  url?: string;
  env?: unknown;
  env_vars?: unknown;
  cwd?: string;
  args?: unknown[];
  enabled_tools?: string[];
  disabled_tools?: string[];
  description?: string;
};

const key = /^[\w-][\w.-]{0,99}$/;
const hash = (s: Buffer) => createHash("sha256").update(s).digest("hex");
export const sensitive = (s: string) =>
  /(?:-----BEGIN .*PRIVATE KEY|(?:password|secret|api[_-]?key|token|authorization|cookie)\s*["']?\s*[:=]\s*["']?\S+|bearer\s+\S+|(?:sk-|glpat-|gh[pousr]_|github_pat_)[\w-]{10,}|:\/\/[^/\s]+@)/i.test(
    s,
  );
function file(path: string, max = 1e6) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > max) throw Error("invalid file");
  return readFileSync(path, "utf8");
}
const codexRoot = () => process.env.CODEX_HOME || join(homedir(), ".codex");
function sources(runtime: string) {
  return runtime === "codex"
    ? [
        ["codex", codexRoot()],
        ["agents", join(homedir(), ".agents")],
      ]
    : [["claude", join(homedir(), ".claude")]];
}
function parseSkill(item: Candidate, text: string, bundled = false) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]+)$/);
  if (!match || !match[2].trim()) throw Error();
  const meta = yaml(match[1], { schema: "failsafe", maxAliasCount: 0 });
  if (
    typeof meta.description !== "string" ||
    (bundled && meta.name !== item.name)
  )
    throw Error();
  if (sensitive(text)) {
    item.reason = "sensitive";
    return;
  }
  item.description = meta.description
    .replace(/(?:\/Users|\/home)\/[^\s]+/g, "…")
    .slice(0, 300);
  item.content = match[2];
}
let bundled: Candidate[] | undefined;
function bundledSkills() {
  return (bundled ??= pstackNames.map((name) => {
    const item: Candidate = {
      id: "pstack:" + name,
      name,
      source: "pstack · " + pstackVersion,
      description: "",
      reason: "",
      content: "",
    };
    try {
      const path = "skills/" + name + "/SKILL.md";
      parseSkill(item, readPstack(path), true);
    } catch {
      item.reason = "invalid";
    }
    return item;
  }));
}
export function coordinationSkills(ids: string[]) {
  return ids.map((id) => {
    const skill = bundledSkills().find((s) => s.id === id && !s.reason);
    if (!skill) throw new PublicError("BOT_POLICY");
    return { id, text: skill.content };
  });
}
export function pstackCatalog() {
  return bundledSkills().map(({ content: _content, ...skill }) => skill);
}
function scan(runtime: string, only?: string[]) {
  const skills = [];
  for (const [source, base] of sources(runtime)) {
    const root = join(base, "skills");
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const id = source + ":" + entry.name;
      if (
        !key.test(entry.name) ||
        sensitive(entry.name) ||
        (only && !only.includes(id))
      )
        continue;
      const item: Candidate = {
        content: "",
        id,
        name: entry.name,
        source: "~/." + source + "/skills",
        description: "",
        reason: "",
      };
      try {
        if (
          !entry.isDirectory() &&
          (!entry.isSymbolicLink() ||
            basename(realpathSync(join(root, entry.name))) !== entry.name)
        )
          throw Error();
        parseSkill(item, file(join(root, entry.name, "SKILL.md"), 60000));
      } catch {
        item.reason = "invalid";
      }
      skills.push(item);
    }
  }
  return skills;
}
export function globalMcp(runtime: string) {
  const codex = runtime === "codex";
  const path = codex
    ? join(codexRoot(), "config.toml")
    : join(homedir(), ".claude.json");
  const source = codex ? "Codex · config.toml" : "Claude · .claude.json";
  const list: Server[] = [
    {
      id: "workhub",
      name: "workhub",
      source: "Workhub",
      description: "Runner",
      reason: "",
      tools: ["node_version"],
    },
  ];
  if (!existsSync(path)) return list;
  const trusted = join(
    process.env.WORKHUB_HOME || join(homedir(), ".workhub"),
    "trusted-mcp.json",
  );
  const policy: Record<
    string,
    { command: string; tools: string[]; sha256: string }
  > = existsSync(trusted) ? JSON.parse(file(trusted)) : {};
  const config = codex
    ? toml(file(path)).mcp_servers
    : JSON.parse(file(path, 5e6)).mcpServers;
  for (const [name, c] of Object.entries<Config>(config ?? {})) {
    if (
      !/^[a-zA-Z0-9_-]{1,96}$/.test(name) ||
      sensitive(name) ||
      !c ||
      typeof c !== "object"
    )
      continue;
    const id = runtime + "-" + name;
    const approval = policy[id];
    const disabled = c.enabled === false || c.disabled === true;
    const allow =
      !disabled &&
      approval &&
      typeof c.command === "string" &&
      isAbsolute(c.command) &&
      existsSync(c.command) &&
      !c.url &&
      !c.env &&
      !c.env_vars &&
      !c.cwd &&
      (!c.args || (Array.isArray(c.args) && c.args.length === 0)) &&
      approval.command === c.command &&
      lstatSync(c.command).isFile() &&
      approval.sha256 === hash(readFileSync(c.command)) &&
      Array.isArray(approval.tools);
    const names: string[] = allow
      ? approval.tools
      : Array.isArray(c.enabled_tools)
        ? c.enabled_tools
        : [];
    const tools = names.filter(
      (t) =>
        typeof t === "string" &&
        key.test(t) &&
        !sensitive(t) &&
        !c.disabled_tools?.includes(t) &&
        (!c.enabled_tools || c.enabled_tools.includes(t)),
    );
    const reason = disabled
      ? "disabled"
      : !allow
        ? "untrusted"
        : !tools.length
          ? "empty"
          : "";
    list.push({
      id,
      name,
      source,
      description:
        typeof c.description === "string" && !sensitive(c.description)
          ? c.description.slice(0, 180)
          : "",
      reason,
      tools,
      ...(!reason
        ? {
            spec: {
              id,
              name,
              executableDigest: approval.sha256,
              enabled: true,
              transport: "stdio",
              command: approval.command,
              args: [],
              envNames: [],
            },
          }
        : {}),
    });
  }
  return list;
}
export function discover(runtime: string) {
  check(["codex", "claude"].includes(runtime), "BOT_POLICY");
  return {
    skills: [
      ...pstackCatalog(),
      ...scan(runtime).map(({ content: _content, ...s }) => s),
    ],
    servers: globalMcp(runtime).map(({ spec: _spec, ...s }) => s),
  };
}
export function bindings(ids: string[]) {
  const grouped = new Map<string, string[]>();
  for (const id of ids) {
    const [server, tool] = id.includes(":") ? id.split(":") : ["workhub", id];
    grouped.set(server, [...(grouped.get(server) || []), tool]);
  }
  return Array.from(grouped, ([serverId, tools]) => ({ serverId, tools }));
}
export function resolveSkills(bot: Selection) {
  const local = bot.skills.filter(
    (id) => id.includes(":") && !id.startsWith("pstack:"),
  );
  const catalog = local.length ? scan(bot.runtime, local) : [];
  return bot.skills.map((id) => {
    if (id === "evidence" || id === "regression")
      return {
        id,
        name: id,
        description:
          id === "evidence"
            ? "Cite paths, observed behavior and concrete evidence. Separate unverified assumptions."
            : "Check edge cases and identify regressions. Report uncovered cases.",
      };
    const skill = (id.startsWith("pstack:") ? bundledSkills() : catalog).find(
      (s) => s.id === id && !s.reason,
    );
    if (!skill) throw new PublicError("BOT_POLICY");
    return {
      id,
      name: skill.name,
      description: skill.description,
      onDemand: id.startsWith("pstack:"),
      execution: {
        kind: "instructions" as const,
        text: id.startsWith("pstack:")
          ? [
              "Workhub pstack " + pstackDigest,
              "Source: " + "skills/" + skill.name + "/SKILL.md",
              "Use read_pstack with a bundle-relative Markdown path for references (omit path for the index). Follow Workhub's frozen role, tool permissions, approval gates and output schema. Report unavailable host capabilities. Never execute bundled scripts or change host configuration.",
              skill.content,
            ].join("\n")
          : skill.content,
      },
    };
  });
}
export function validExtensions(bot: Selection & { mcp: string[] }) {
  try {
    if (
      bot.mcp.some(
        (id) => !/^(?:node_version|(?:codex|claude)-[\w-]+:[\w.-]+)$/.test(id),
      )
    )
      return false;
    resolveSkills(bot);
    if (!bot.mcp.length) return true;
    const servers = bot.mcp.every((id) => id === "node_version")
      ? [{ id: "workhub", reason: "", tools: ["node_version"] }]
      : globalMcp(bot.runtime);
    return bindings(bot.mcp).every((b) =>
      servers.some(
        (s) =>
          !s.reason &&
          s.id === b.serverId &&
          b.tools.every((t) => s.tools.includes(t)),
      ),
    );
  } catch {
    return false;
  }
}

export function approvedServers() {
  return ["codex", "claude"].flatMap((runtime) => {
    try {
      return globalMcp(runtime).flatMap((s) => (s.spec ? [s.spec] : []));
    } catch {
      return [];
    }
  });
}
