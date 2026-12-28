import { readFileSync, realpathSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { XMLParser, XMLValidator } from "fast-xml-parser";
export interface ReportSummary {
  format: "junit" | "json" | "text" | "lcov";
  tests: number | null;
  failures: number | null;
  skipped: number | null;
  inconclusive: boolean;
}
export function parseReport(
  format: ReportSummary["format"],
  content: string,
): ReportSummary {
  const summary: ReportSummary = {
    format,
    tests: null,
    failures: null,
    skipped: null,
    inconclusive: false,
  };
  if (format === "json") {
    JSON.parse(content);
    return summary;
  }
  if (format !== "junit") return summary;
  if (XMLValidator.validate(content) !== true)
    throw Error("JUnit report is not valid XML");
  const document = new XMLParser({
    ignoreAttributes: false,
    processEntities: false,
  }).parse(content) as Record<string, unknown>;
  let tests = 0,
    failures = 0,
    skipped = 0,
    suites = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (node.testsuite) {
      visit(node.testsuite);
      return;
    }
    if (node.testsuites) {
      visit(node.testsuites);
      return;
    }
    if (node["@_tests"] !== undefined) {
      suites++;
      const number = (key: string) => {
        const n = Number(node["@_" + key] ?? 0);
        if (!Number.isInteger(n) || n < 0) throw Error("Invalid JUnit counter");
        return n;
      };
      tests += number("tests");
      failures += number("failures") + number("errors");
      skipped += number("skipped");
    } else if (node.testcase) {
      const cases = Array.isArray(node.testcase)
        ? node.testcase
        : [node.testcase];
      suites++;
      for (const item of cases) {
        tests++;
        if (item && typeof item === "object") {
          if ("failure" in item || "error" in item) failures++;
          if ("skipped" in item) skipped++;
        }
      }
    }
  };
  visit(document);
  if (failures + skipped > tests)
    throw Error("JUnit counters are inconsistent");
  return {
    ...summary,
    tests,
    failures,
    skipped,
    inconclusive: suites === 0 || tests === 0 || skipped === tests,
  };
}
export function readTestReport(
  root: string,
  path: string,
  format: ReportSummary["format"],
) {
  if (
    path.startsWith("/") ||
    path.split(/[\\/]/).includes("..") ||
    /(^|[\\/])\.env(?:$|\.)/.test(path)
  )
    throw Error("Report path must stay inside the checkout");
  const base = realpathSync(root),
    file = realpathSync(resolve(base, path));
  if (!file.startsWith(base + sep) || !statSync(file).isFile())
    throw Error("Invalid report file");
  if (statSync(file).size > 2 * 1024 * 1024) throw Error("Report exceeds 2MB");
  const content = readFileSync(file, "utf8");
  return {
    content,
    modifiedAt: statSync(file).mtimeMs,
    summary: parseReport(format, content),
  };
}
