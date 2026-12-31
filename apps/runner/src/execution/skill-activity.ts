import { pstackPaths } from "@workhub/contracts/pstack";
import type { SkillActivity } from "@workhub/contracts/browser";

const references = new Set(pstackPaths);

// Keep summaries only. A catalog request is not a document read. Raw tool
// arguments and report contents must never be copied into the preview.
export function observeSkills(
  publish: (kind: SkillActivity["kind"], skill: string, proof?: string) => void,
) {
  const available = new Set<string>();
  const artifacts = new Set<string>();
  const seen = new Map<string, { live: number; recorded: number }>();
  function call(value: unknown, fromTrace = false) {
    if (!value || typeof value !== "object") return;
    const { name, args, status, excerpts } = value as {
      name?: string;
      excerpts?: unknown;
      args?: { id?: unknown; path?: unknown };
      status?: string;
    };
    if (status !== "succeeded" || !args || typeof args !== "object") return;
    if (
      name === "read_artifact" &&
      typeof args.id === "string" &&
      /^artifact-[a-f0-9-]{36}$/.test(args.id)
    )
      artifacts.add(args.id);
    if (name !== "read_pstack") return;
    const path = args.path === undefined ? "" : args.path;
    if (typeof path !== "string" || (path && !references.has(path))) return;
    // A delivered excerpt is eligible for an explicit citation, but never
    // counts as a full document read or as use by itself.
    const sources = path
      ? [path]
      : Array.isArray(excerpts)
        ? excerpts.slice(0, 3)
        : [];
    for (const source of sources) {
      if (typeof source !== "string" || !references.has(source)) continue;
      const match = source.match(/^skills\/([\w-]+)\/SKILL\.md$/);
      if (match) available.add("pstack:" + match[1]);
    }
    // A live tail can skip earlier lines during a burst. Reconcile each
    // resource separately against the complete call list on completion.
    const counts = seen.get(path) ?? { live: 0, recorded: 0 };
    seen.set(path, counts);
    if (
      fromTrace
        ? ++counts.live <= counts.recorded
        : ++counts.recorded <= counts.live
    )
      return;
    publish(path ? "document" : "index", path);
  }
  return {
    event(type: string, payload: unknown) {
      if (type === "tool.called") call(payload);
      if (
        type !== "skill.loaded" ||
        !payload ||
        typeof payload !== "object" ||
        !("skillId" in payload) ||
        typeof payload.skillId !== "string"
      )
        return;
      available.add(payload.skillId);
      publish("loaded", payload.skillId);
    },
    trace: (value: unknown) => call(value, true),
    report(text: string) {
      if (!artifacts.size) return;
      // Require an explicit attribution with a matching artifact read in
      // this attempt. Never infer skill use from ordinary file operations.
      for (const line of text.split("\n")) {
        const citation = line.match(
          /^(?:Applied|Used|已使用|已应用)\s+\x60?(pstack:[\w-]+)\x60?\s+(artifact-[a-f0-9-]{36})\b/i,
        );
        if (
          citation &&
          available.has(citation[1]) &&
          artifacts.has(citation[2])
        ) {
          publish("cited", citation[1], citation[2]);
          available.delete(citation[1]);
        }
      }
    },
  };
}
