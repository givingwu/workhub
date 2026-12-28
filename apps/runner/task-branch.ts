import conventional from "@commitlint/config-conventional";
import { check } from "@workhub/contracts/errors.ts";
import type { Publication } from "./run.types.ts";

// commitlint defines the allowed types. Git ref layout is a Workhub convention.
const types = new Set(conventional.rules["type-enum"][2]);
const prefix = /^([a-z]+)(?:\([^()]+\))?!?:\s*/i;
const hints: [RegExp, string][] = [
  [
    /^(?:fix(?:es)?|bug|repair|correct|prevent|restore|resolve)\b|修复|修正|报错|异常|故障|缺陷/i,
    "fix",
  ],
  [/^(?:docs?|document|readme)\b|文档/i, "docs"],
  [/^(?:test|tests)\b|补充测试/i, "test"],
  [/^refactor\b|重构/i, "refactor"],
  [/^(?:perf|optimize)\b|性能优化/i, "perf"],
  [
    /^(?:feat|feature|add|support|implement|enable|introduce|demonstrate)\b|新增|增加|支持|实现/i,
    "feat",
  ],
];
function inferType(title: string, issueTitle: string) {
  for (const text of [title, issueTitle]) {
    const type = prefix.exec(text)?.[1].toLowerCase();
    if (type && types.has(type)) return type;
  }
  for (const text of [title, issueTitle]) {
    const hint = hints.find(([pattern]) => pattern.test(text));
    if (hint) return hint[1];
  }
  return "chore";
}
function slug(title: string) {
  return (
    title
      .replace(prefix, "")
      .replace(/\[skip ci\]/gi, "")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.slice(0, 6)
      .join("-")
      .slice(0, 48)
      .replace(/-+$/, "") || undefined
  );
}
export function branchFor(
  issue: { number: number; title?: string },
  delivery: { title: string; type?: string; suffix?: string },
) {
  const type = delivery.type ?? inferType(delivery.title, issue.title ?? "");
  const suffix = delivery.suffix;
  check(
    Number.isSafeInteger(issue.number) &&
      issue.number > 0 &&
      types.has(type) &&
      (suffix === undefined || /^[a-z0-9][a-z0-9-]{0,31}$/.test(suffix)),
    "DRAFT_PLAN",
  );
  const short =
    suffix?.replace(/-+/g, "-").replace(/-$/, "") ?? slug(delivery.title);
  return {
    type,
    branch: type + "/issue-" + issue.number + (short ? "-" + short : ""),
  };
}

// An existing draft keeps its frozen ref even if the public title changes.
export function validBranch(number: number, p: Publication) {
  if (!Number.isSafeInteger(number) || number <= 0) return false;
  if (p.suffix !== undefined && !/^[a-z0-9][a-z0-9-]{0,31}$/.test(p.suffix))
    return false;
  if (p.type === undefined)
    return (
      p.branch === "workhub/issue-" + number + (p.suffix ? "-" + p.suffix : "")
    );
  if (!types.has(p.type)) return false;
  return (
    p.branch ===
    branchFor(
      { number },
      { type: p.type, title: p.branchTitle ?? p.title, suffix: p.suffix },
    ).branch
  );
}
export function continueBranch(
  number: number,
  current: Publication,
  prior: Publication,
) {
  check(current.suffix === prior.suffix && validBranch(number, prior), "STALE");
  return {
    ...current,
    branch: prior.branch,
    type: prior.type,
    branchTitle: prior.branchTitle ?? prior.title,
  };
}
