import * as z from "zod/mini";
if (typeof window !== "undefined") z.config({ jitless: true });
export const routeSearch = z.partial(
  z.object({
    list: z.string(),
    all: z.string(),
    repo: z.string(),
    issue: z.string().check(z.regex(/^\d+$/)),
    view: z.string(),
    tab: z.string(),
    run: z.string(),
    from: z.string(),
    start: z.string(),
  }),
);
export const runEvent = z.object({
  type: z.string(),
  step: z.string(),
  seq: z.int(),
});

// Preview frames are advisory only. They never enter the run event log.
export const monitorRequest = z.strictObject({
  owner: z.string().check(z.minLength(1)),
  ids: z
    .array(z.string().check(z.minLength(1), z.maxLength(100)))
    .check(z.minLength(1), z.maxLength(4)),
});
export type MonitorRequest = z.infer<typeof monitorRequest>;
const skillActivity = z.object({
  agent: z.string().check(z.maxLength(80)),
  kind: z.enum(["loaded", "index", "document", "command", "mcp", "cited"]),
  skill: z.string().check(z.maxLength(180)),
  count: z.int().check(z.gte(1)),
  at: z.int(),
  proof: z.optional(z.string().check(z.regex(/^artifact-[a-f0-9-]{36}$/))),
});
export type SkillActivity = z.infer<typeof skillActivity>;
export const monitorFrame = z.object({
  id: z.string(),
  seq: z.int(),
  at: z.int(),
  kind: z.enum(["code", "browser", "tests", "activity", "skills"]),
  skills: z.optional(z.array(skillActivity).check(z.maxLength(64))),
  target: z.optional(
    z.object({
      x: z.int().check(z.gte(0), z.lte(16384)),
      y: z.int().check(z.gte(0), z.lte(16384)),
      width: z.int().check(z.gte(1), z.lte(16384)),
      height: z.int().check(z.gte(1), z.lte(16384)),
    }),
  ),
  text: z.string().check(z.maxLength(6000)),
  image: z.optional(
    z.string().check(z.maxLength(180000), z.regex(/^\/9j\/[A-Za-z0-9+/]+=*$/)),
  ),
});
export type MonitorFrame = z.infer<typeof monitorFrame>;
