import {
  observationChecks,
  proposeObservation,
} from "../verification/supplement.mts";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { extractScreenshot } from "../verification/screenshot.mts";

import { plannedChecks } from "@workhub/contracts/acceptance";

import { type Attempt, type RunState, type StepDef } from "@workhub/contracts";
import { digest } from "@workhub/contracts/digest";
import { readTestReport } from "@workhub/agent/verification";

import type { CheckPorts } from "./ports.ts";
export async function runChecks(
  ports: CheckPorts,
  state: RunState,
  step: StepDef,
  attempt: Attempt,
  signal: AbortSignal,
) {
  const before = await ports.repository.snapshot(state.id, state.worktree!);
  const selected = Array.isArray(step.config.criterionIds)
    ? new Set(step.config.criterionIds as string[])
    : null;
  const criteria = plannedChecks(state.input).filter(
    (c) => !selected || c.criterionIds.some((id) => selected.has(id)),
  );
  if (step.config.supplement === true) {
    const observation = await proposeObservation(state, step.title, signal);
    signal.throwIfAborted();
    (state.supplements ??= []).push(observation);
    ports.journal.event(
      state,
      step.id,
      "evidence.supplement",
      observation.criterionId,
      { base: state.baseCommit, snapshot: before },
      attempt.id,
    );
  }
  const supplements = observationChecks(state);
  if (supplements.some((extra) => criteria.some((c) => c.id === extra.id)))
    throw Error("Observation conflicts with a frozen check");
  const concurrency =
    step.config.parallel === true
      ? Math.min(Number(step.config.concurrency || 4), 8)
      : 1;
  criteria.push(...supplements);
  let cursor = 0;
  let technicalError: string | null = null;
  const stopped = new AbortController();
  const checkSignal = AbortSignal.any([signal, stopped.signal]);
  const work = async () => {
    while (cursor < criteria.length && !checkSignal.aborted) {
      const c = criteria[cursor++];
      if (signal.aborted) throw Error("Cancelled");
      const extra = supplements.find((item) => item === c);
      if (
        !extra &&
        !state.input.checks.some(
          (check) => digest(check.command) === digest(c.command),
        )
      )
        throw Error("Check command exceeds the frozen agent allowlist");
      ports.journal.event(
        state,
        step.id,
        "check.started",
        c.id,
        { argv: c.command },
        attempt.id,
      );
      const label = c.id.slice(0, 90);
      const browser =
        c.command[0] === process.execPath &&
        ["browser-check.ts", "component-check.mts"].some(
          (name) =>
            c.command[1] ===
            fileURLToPath(new URL("../verification/" + name, import.meta.url)),
        );
      ports.monitor?.test(state.id, label, "RUN");
      const checkStarted = Date.now();
      const r = await ports.processes.run(state.id, c.command, {
        cwd: state.worktree!,
        signal: checkSignal,
        attemptId: attempt.id,
        timeoutMs: 300000,
        onLine: (line) => ports.monitor?.line(state.id, label, line),
        onPreview:
          browser && ports.monitor
            ? (line) => ports.monitor?.browser(state.id, label, line)
            : undefined,
      });
      ports.journal.processArtifact(state, attempt, r.log);
      const { image, text } = extractScreenshot(r.stdout);
      r.stdout = extra
        ? "Baseline " +
          state.baseCommit +
          ": " +
          extra.baseline +
          "\nCurrent: " +
          text
        : text;
      const screenshot = image
        ? ports.journal.artifact(state, attempt, "screenshot", image).id
        : undefined;
      const missingImage =
        "requireScreenshot" in c && c.requireScreenshot && !image;
      if (missingImage)
        r.stderr += "\nRequired PNG screenshot missing or invalid";
      const artifact = ports.journal.artifact(
        state,
        attempt,
        "command",
        JSON.stringify({ argv: c.command, cwd: state.worktree, ...r }, null, 2),
      );
      const reportRefs: NonNullable<RunState["evidence"][number]["reports"]> =
        [];
      let reportError: string | null = missingImage
        ? "report_unavailable"
        : null;
      for (const report of c.reports || []) {
        try {
          const actual = readTestReport(
            state.worktree!,
            report.path,
            report.format,
          );
          if (actual.modifiedAt + 1 < checkStarted)
            throw Error("Report predates the current check");
          const a = ports.journal.artifact(
            state,
            attempt,
            "test-report",
            actual.content,
          );
          reportRefs.push({ artifactId: a.id, ...actual.summary });
          if (actual.summary.inconclusive) reportError = "report_inconclusive";
        } catch (error) {
          reportError = "report_unavailable";
          ports.journal.event(
            state,
            step.id,
            "report.unavailable",
            (error as Error).message,
            { criterionId: c.id, path: report.path },
            attempt.id,
          );
        }
      }
      const reportFailed = reportRefs.some((r) => (r.failures || 0) > 0);
      ports.monitor?.test(
        state.id,
        label,
        (!r.error && !reportError && !reportFailed ? "PASS" : "FAIL") +
          " · " +
          (Date.now() - checkStarted) +
          " ms",
      );
      for (const criterionId of c.criterionIds)
        state.evidence.push({
          id: "evidence-" + randomUUID(),
          criterionId,
          checkId: state.id + "-" + c.id,
          attemptId: attempt.id,
          artifactIds: [
            artifact.id,
            ...(screenshot ? [screenshot] : []),
            ...reportRefs.map((r) => r.artifactId),
          ],
          kind: c.kind,
          reports: reportRefs,
          snapshotId: before,
          collectedAt: new Date().toISOString(),
          argv: [...c.command],
          cwd: state.worktree!,
          exitCode: r.code,
          terminationReason: r.reason || reportError,
          passed: !r.error && !reportError && !reportFailed,
          output: r.stdout.slice(-8000) + "\n" + r.stderr.slice(-2000),
        });
      ports.journal.event(
        state,
        step.id,
        "check.completed",
        c.id,
        {
          exitCode: r.code,
          terminationReason: r.reason,
          artifactId: artifact.id,
        },
        attempt.id,
      );
      if (r.reason) {
        technicalError ||= `Check ${c.id} interrupted: ${r.reason}`;
        stopped.abort();
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, criteria.length) }, () =>
      work(),
    ),
  );
  if (technicalError) throw Error(technicalError);
  const after = await ports.repository.snapshot(state.id, state.worktree!);
  if (before !== after) {
    state.checkSnapshot = null;
    state.limitations.push(
      "Check commands changed the worktree; evidence is stale.",
    );
  } else state.checkSnapshot = before;
  state.verifiedSnapshot = null;
  return `${criteria.length} checks executed with concurrency ${concurrency}`;
}
