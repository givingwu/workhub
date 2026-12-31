import {
  bindings as groupTools,
  validExtensions,
  pstackCatalog,
  sensitive,
} from "./discovery.ts";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { check } from "@workhub/contracts/errors";
import { builtins, defaults, digest } from "../workflow/workflow.mts";

export interface CatalogStore {
  get(key: string): unknown;
  put(key: string, value: unknown): void;
}
export type Role = keyof typeof builtins;
export type BotEntry = z.infer<typeof entry> & { version: number };
interface SavedEntry extends Pick<
  BotEntry,
  "id" | "role" | "name" | "instructions" | "version"
> {
  enabled?: boolean;
  runtime?: { kind: BotEntry["runtime"] };
  skills?: { id: string }[];
  mcp?: ReturnType<typeof groupTools>;
}
const coordinator = z
  .object({
    instructions: z
      .string()
      .trim()
      .max(1000)
      .refine((value) => !sensitive(value)),
    skills: z.array(z.string().max(120)).max(12),
  })
  .strict();
interface SavedCatalog {
  coordinator?: z.infer<typeof coordinator>;
  entries?: SavedEntry[];
  names?: Partial<typeof defaults>;
  bots?: Partial<typeof defaults>;
  versions?: Record<Role, number>;
  bindings?: Record<Role, { id: string }>;
  revision?: string;
}

export const roles = Object.keys(defaults) as Role[];
const entry = z
  .object({
    version: z.number().optional(),
    id: z.string().min(1),
    role: z.enum(roles),
    name: z
      .string()
      .trim()
      .max(48)
      .regex(/^[^\r\n]*$/),
    instructions: z
      .string()
      .max(1000)
      .refine((v) => !!v.trim()),
    enabled: z.boolean(),
    runtime: z.enum(["codex", "claude"]),
    skills: z.array(z.string().max(120)).max(12),
    mcp: z
      .array(
        z.string().regex(/^(?:node_version|(?:codex|claude)-[\w.-]+:[\w.-]+)$/),
      )
      .max(32),
  })
  .strict();
const schema = z
  .object({
    coordinator: coordinator.optional(),
    entries: z.array(entry).min(3).max(40),
    bindings: z.record(z.enum(roles), z.string()),
    revision: z.string(),
  })
  .strict();
// Only the initial team gets a starter pool. An explicitly empty pool stays empty.
const starterSkills: Record<Role, string[]> = {
  research: ["blast-radius", "principle-attack-the-premise", "how"],
  fix: [
    "principle-boundary-discipline",
    "principle-fix-root-causes",
    "principle-test-behavior-not-implementation",
    "principle-make-operations-idempotent",
  ],
  review: [
    "blast-radius",
    "principle-prove-it-works",
    "principle-test-behavior-not-implementation",
  ],
};

export function roster(store: CatalogStore, account: unknown) {
  const key = digest(account),
    raw = store.get("catalog:" + key) as SavedCatalog | null;
  const legacy = store.get("bots:" + key) as typeof defaults | null;
  const bots = raw?.bots ?? legacy ?? defaults;
  const names =
    raw?.names ??
    (store.get("names:" + key) as Partial<typeof defaults> | null) ??
    {};
  const saved = raw?.entries ?? [];
  const entries = roles
    .map<SavedEntry>(
      (role) =>
        saved.find((e) => e.id === builtins[role]) ?? {
          role,
          id: builtins[role],
          version: raw?.versions?.[role] ?? 1,
          name: names[role] ?? "",
          instructions: bots[role] ?? "",
          skills:
            raw || legacy
              ? []
              : starterSkills[role].map((name) => ({ id: "pstack:" + name })),
        },
    )
    .concat(saved.filter((e) => !Object.values(builtins).includes(e.id)))
    .map((e) => ({
      id: e.id,
      role: e.role,
      name: e.name,
      instructions: e.instructions,
      enabled: e.enabled !== false,
      runtime: e.runtime?.kind ?? "codex",
      skills: (e.skills ?? []).map((s) => s.id),
      mcp: (e.mcp ?? []).flatMap((b) =>
        b.serverId === "workhub"
          ? b.tools
          : b.tools.map((t) => b.serverId + ":" + t),
      ),
      version: e.version,
    }));
  const bindings = Object.fromEntries(
    roles.map((role) => [role, raw?.bindings?.[role]?.id ?? builtins[role]]),
  );
  return {
    entries,
    bindings,
    coordinator: raw?.coordinator ?? { instructions: "", skills: [] },
    revision: digest([entries, bindings, raw?.revision]),
  };
}
export function saveRoster(
  store: CatalogStore,
  account: unknown,
  previous: ReturnType<typeof roster>,
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  check(parsed.success, "BOT_POLICY");
  const { entries, bindings, revision } = parsed.data;
  check(previous.revision === revision, "BOT_STALE");
  const lead = parsed.data.coordinator ?? previous.coordinator;
  const available = new Set(
    pstackCatalog()
      .filter((s) => !s.reason)
      .map((s) => s.id),
  );
  check(
    new Set(lead.skills).size === lead.skills.length &&
      lead.skills.every((id) => available.has(id)),
    "BOT_POLICY",
  );
  const ids = new Map<string, string>();
  const records = entries.map((e) => {
    check(!ids.has(e.id), "BOT_CONFIG");
    const old = previous.entries.find((b) => b.id === e.id);
    check(old ? old.role === e.role : e.id.startsWith("new-"), "BOT_POLICY");
    const id = old?.id ?? "bot-" + randomUUID();
    ids.set(e.id, id);
    check(id === builtins[e.role] ? e.enabled : !!e.name, "BOT_CONFIG");
    check(new Set(e.skills).size === e.skills.length, "BOT_POLICY");
    check(
      new Set(e.mcp).size === e.mcp.length && validExtensions(e),
      "BOT_POLICY",
    );
    const version = old
      ? old.version +
        Number(
          (Object.keys(e) as (keyof typeof e)[]).some(
            (k) => k !== "version" && digest(e[k]) !== digest(old[k]),
          ),
        )
      : 1;
    return {
      ...e,
      id,
      version,
      runtime: { kind: e.runtime },
      skills: e.skills.map((id) => ({ id })),
      mcp: groupTools(e.mcp),
    };
  });
  const selected: Record<string, { id: string; version: number | null }> = {};
  for (const role of roles) {
    check(
      records.some((e) => e.id === builtins[role] && e.role === role),
      "BOT_POLICY",
    );
    const id = ids.get(bindings[role]) ?? bindings[role];
    const bot = records.find((e) => e.id === id && e.role === role);
    check(bot || id === previous.bindings[role], "BOT_POLICY");
    selected[role] = { id, version: bot?.version ?? null };
  }
  store.put("catalog:" + digest(account), {
    schemaVersion: 3,
    coordinator: lead,
    revision: randomUUID(),
    entries: records,
    bindings: selected,
  });
}
export function problem(bot?: BotEntry) {
  if (!bot?.enabled) return "BOT_BINDING";
  if (!bot.instructions?.trim()) return "BOT_CONFIG";
  const { version: _version, ...input } = bot;
  return entry.safeParse(input).success && validExtensions(input)
    ? null
    : "BOT_POLICY";
}
