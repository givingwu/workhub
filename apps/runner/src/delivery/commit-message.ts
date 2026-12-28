import lint from "@commitlint/lint";
import load from "@commitlint/load";
import { fileURLToPath } from "node:url";
import { check } from "@workhub/contracts/errors";
import conventional from "@commitlint/config-conventional";

// Only load the trusted Workhub policy, never configuration from an Issue checkout.
const root = fileURLToPath(new URL("../../../../", import.meta.url));
let policy: ReturnType<typeof load> | undefined;
export async function checkMessage(title: string) {
  const config = await (policy ??= load(
    {},
    { cwd: root, file: "commitlint.config.ts" },
  ));
  const result = await lint(title, config.rules, {
    parserOpts: config.parserPreset?.parserOpts as NonNullable<
      Parameters<typeof lint>[2]
    >["parserOpts"],
    plugins: config.plugins,
    defaultIgnores: false,
  });
  check(result.valid && !/[\r\n]/.test(title), "DRAFT_TITLE");
}

export function commitMessage(title: string, type: string) {
  const raw = title.trim().replace(/^Draft:\s*/i, "");
  const header = /^([a-z]+)(\([^()]+\))?(!)?:\s*/i.exec(raw);
  const typed =
    header &&
    conventional.rules["type-enum"][2].includes(header[1].toLowerCase());
  check(!typed || type === header[1].toLowerCase(), "DRAFT_TITLE");
  const prefix =
    type +
    (typed ? (header[2] ?? "").toLowerCase() + (header[3] ?? "") : "") +
    ": ";
  // Retain a CI safety tag, including when shortening an overlong public title.
  const tag = /\s+\[(?:skip ci|ci skip)\]$/i.exec(raw)?.[0] ?? "";
  const subject = raw
    .slice(typed ? header[0].length : 0, raw.length - tag.length)
    .trim()
    .replace(/^[A-Z](?=[a-z])/u, (c) => c.toLowerCase());
  const limit =
    conventional.rules["header-max-length"][2] - prefix.length - tag.length;
  check(limit > 0, "DRAFT_TITLE");
  const short = subject
    .slice(0, limit)
    .replace(/[\uD800-\uDBFF]$/u, "")
    .trimEnd()
    .replace(/\.+$/, "")
    .trimEnd();
  check(short.length > 0, "DRAFT_TITLE");
  return prefix + short + tag;
}
