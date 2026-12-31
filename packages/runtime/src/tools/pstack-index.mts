import { skillSteps } from "./skill-steps.mts";
import { pstackPaths, readPstack } from "@workhub/contracts/pstack";
import { parse } from "yaml";

const choices = {
  research: [
    "how",
    "principle-fix-root-causes",
    "principle-attack-the-premise",
  ],
  fix: [
    "principle-sequence-verifiable-units",
    "principle-boundary-discipline",
    "principle-prove-it-works",
  ],
  review: [
    "blast-radius",
    "principle-test-behavior-not-implementation",
    "principle-prove-it-works",
  ],
} as const;
export type DiscoveryRole = keyof typeof choices;

const aliases = new Map([
  ["调试", "debug"],
  ["排查", "debug"],
  ["根因", "root-causes"],
  ["回归", "regression"],
  ["测试", "test"],
  ["验证", "verify"],
  ["架构", "architect"],
  ["评审", "review"],
  ["文档", "writing"],
]);

// Related concepts supplement upstream descriptions. They never alias an
// unavailable host skill to a different file or grant access to that file.
const topics = new Map([
  [
    "principle-experience-first",
    "frontend ux interface design product 前端 交互",
  ],
  ["principle-prove-it-works", "acceptance smoke verify evidence 验收 复现"],
  [
    "principle-test-behavior-not-implementation",
    "acceptance frontend testing integration 验收 测试",
  ],
  [
    "principle-boundary-discipline",
    "standards validation api cli configuration adapter 规范",
  ],
  [
    "principle-minimize-reader-load",
    "maintainability readability standards review 可读性",
  ],
  ["technical-writing", "documentation readme docs guide 文档"],
  ["principle-fix-root-causes", "diagnosis debugging troubleshoot 故障"],
  ["blast-radius", "regression compatibility dependencies review 兼容"],
]);

function describe(path: string): string {
  if (!path.endsWith("/SKILL.md")) return "";
  const header = readPstack(path).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!header) return "";
  const meta = parse(header[1], { schema: "failsafe", maxAliasCount: 0 });
  return typeof meta.description === "string"
    ? meta.description.replace(/\s+/g, " ").trim()
    : "";
}

function entry(path: string, description: string) {
  return description
    ? JSON.stringify({ path }) +
        " — " +
        (description.length > 220
          ? description.slice(0, 217) + "…"
          : description)
    : path;
}

// Only bundle metadata and the frozen role participate. No issue text, repository
// files, report contents or previous attempts are added to the search corpus.
export function pstackIndex(
  role?: DiscoveryRole,
  query = "",
  onPreview?: (path: string) => void,
) {
  const key = query.trim().toLowerCase();
  const terms = query
    .toLowerCase()
    .trim()
    .split(/[\s._/:-]+/)
    .filter((term) => term && !["not", "the", "and", "no", "of"].includes(term))
    .map((term) => aliases.get(term) ?? term);
  const paths =
    role && Object.hasOwn(choices, role)
      ? choices[role]
          .map((name) => "skills/" + name + "/SKILL.md")
          .filter((path) => pstackPaths.includes(path))
      : [];
  const help =
    'Open one document with {"path":"<exact path>"}. Search names and descriptions with {"query":"..."}. References do not grant additional tools or permissions.';
  function preview(path: string, description: string) {
    const label = entry(path, description);
    if (!description) return label;
    const steps = skillSteps(path);
    if (!steps) return label;
    onPreview?.(path);
    return label + " | Steps: " + steps;
  }
  const suggestions = () =>
    paths.length
      ? ["Suggested for " + role, ...paths.map((p) => preview(p, describe(p)))]
      : [];
  if (terms.length) {
    const matches = pstackPaths
      .map((path) => {
        const description = describe(path);
        const name = path.toLowerCase();
        const words = description.toLowerCase().split(/[^a-z0-9]+/);
        const skill = name.match(/^skills\/([^/]+)\/skill\.md$/)?.[1];
        const tags = skill ? topics.get(skill)?.split(" ") : undefined;
        const exact =
          name === key ||
          skill === key ||
          (skill !== undefined && "pstack:" + skill === key);
        const score = terms.reduce((n, t) => {
          if (name.includes(t)) return n + 4;
          if (tags?.includes(t)) return n + 3;
          return words.some((word) => word.startsWith(t)) ? n + 1 : n;
        }, 0);
        return { exact, score, path, description };
      })
      .filter((r) => r.exact || r.score > 0)
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score);
    return [
      help,
      ...(matches.length
        ? [
            matches[0].exact
              ? "Exact match first"
              : "Related references (no exact name match)",
          ]
        : ["No matches. Omit query for the directory.", ...suggestions()]),
      ...matches
        .slice(0, 10)
        .map((r, i) =>
          i < 3 ? preview(r.path, r.description) : entry(r.path, r.description),
        ),
    ].join("\n");
  }
  return [
    help,
    ...suggestions(),
    "Bundle paths",
    ...pstackPaths.filter((p) => !paths.includes(p)),
  ].join("\n");
}
