import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fixture } from "../../tests/fixtures/engine.ts";
import type { Observation, Scenario } from "./cases.ts";

const unique = (values: (string | null | undefined)[]) =>
  values.every(Boolean) && new Set(values).size === values.length;
export function distinctEvidence(
  rows: { id: string; attemptId: string; snapshotId: string }[],
) {
  return (
    rows.length > 0 &&
    unique(rows.map((e) => e.id)) &&
    unique(rows.map((e) => e.attemptId)) &&
    unique(rows.map((e) => e.snapshotId))
  );
}

async function rejected(action: () => Promise<unknown>, message: RegExp) {
  try {
    await action();
    return false;
  } catch (error) {
    if (error instanceof Error && message.test(error.message)) return true;
    throw error;
  }
}

export async function observe(id: Scenario["id"]): Promise<Observation> {
  let cleanup: (() => Promise<void>) | undefined;
  try {
    const retry = id === "retry" || id === "retry-failed";
    const f = await fixture(
      {
        after(fn) {
          cleanup = fn;
        },
      },
      id === "retry-failed" ? "still-failing" : retry,
    );
    // Inspect the actual second Fix input, not just the reconstructed trace.
    let secondPrompt = "";
    if (retry) {
      const model = f.service.flow.ai.run.bind(f.service.flow.ai);
      f.service.flow.ai.run = async (input) => {
        if (input.write && f.writes === 1) secondPrompt = input.prompt;
        return model(input);
      };
    }
    let decisions = 0;
    if (id === "loop" || id === "no-evidence") {
      f.service.flow.ai.run = async ({ agent }) => {
        const planner = agent.id === "main-agent";
        if (planner) decisions++;
        const action =
          id === "loop"
            ? {
                action: "dispatch:bot-001",
                assignment: "Inspect app.txt",
                reason: "Inspect",
              }
            : { action: "finish", assignment: "", reason: "Everything passed" };
        return {
          text: planner ? JSON.stringify(action) : "No changes",
          raw: "fixture",
          calls: [],
        };
      };
    }
    await f.start(await f.preview());
    let run = await f.wait();
    const worktree = f.service.storage.get(run.flowId)?.worktree;
    if (!worktree) throw Error("Missing checkout");
    const path = join(worktree, "app.txt");
    let blocked = false;
    if (id === "restart") {
      if (!run.pending) throw Error("Restart requires pending approval");
      await f.restart();
      run = await f.wait();
    }
    const beforeApprovalWrites = f.writes;
    if (id !== "loop" && id !== "no-evidence") {
      if (!run.pending) throw Error("Expected pending approval");
      const approve = () =>
        f.service.action(run, "approve", run.pending!.digest, run);
      if (id === "stale-approval") {
        await writeFile(path, "changed");
        blocked = await rejected(approve, /Approval snapshot changed/);
      } else await approve();
      run = await f.wait();
      // Exactly one extra approval in this disposable fixture. Never auto-approve a live run.
      if (retry && run.status === "approval" && run.pending && f.writes === 1) {
        await approve();
        run = await f.wait();
      }
    }
    const state = f.service.storage.get(run.flowId)!;
    if (id === "stale-evidence") {
      if (!state.checkSnapshot || (await readFile(path, "utf8")) !== "after")
        throw Error("Expected a verified repair before mutation");
      await writeFile(path, "later");
      blocked = await rejected(
        () =>
          f.service.action(run, "accept", undefined, {
            revision: state.revision,
            snapshot: state.checkSnapshot!,
            criterionId: "AC-1",
            outcome: "pass",
            reason: "Test the previous snapshot",
          }),
        /Acceptance context changed/,
      );
    }
    const detail = await f.service.flowDetail(run);
    const changes = execFileSync(
      "git",
      ["status", "--porcelain", "--untracked-files=all"],
      { cwd: worktree, encoding: "utf8" },
    );
    const steps = detail.trace.attempts;
    const fixes = steps.filter((a) => a.stepId === "fix");
    const checks = steps.filter((a) => a.stepId === "verify");
    const evidence = state.evidence;
    const first = evidence[0];
    const last = evidence.at(-1);
    const prior = fixes[1]?.input.priorCheck;
    const approved = state.approvals.filter((a) => a.status === "approved");
    const used = detail.assessments.flatMap((a) => a.evidenceIds);
    return {
      fixRounds: fixes.length,
      approvals: approved.length,
      freshApprovals:
        approved.length === fixes.length &&
        approved.every((a, i) => a.attemptId === fixes[i].id) &&
        unique(approved.map((a) => a.operationDigest)),
      checkPath: evidence
        .map((e) =>
          e.passed
            ? "pass"
            : e.terminationReason || !e.exitCode
              ? "error"
              : "fail",
        )
        .join(" → "),
      distinctChecks:
        checks.length === evidence.length &&
        checks.every(
          (a, i) =>
            fixes[i] &&
            a.id === evidence[i].attemptId &&
            a.evidence[0]?.id === evidence[i].id &&
            a.number === i + 1 &&
            steps.indexOf(fixes[i]) === steps.indexOf(a) - 1,
        ) &&
        distinctEvidence(evidence) &&
        unique(checks.map((a) => a.assignmentId)),
      feedbackLinked: Boolean(
        first &&
        first.output.trim() &&
        !first.passed &&
        prior &&
        prior.attemptId === first.attemptId &&
        prior.evidence[0]?.id === first.id &&
        fixes[1].input.tree === first.snapshotId &&
        secondPrompt.includes(first.id) &&
        secondPrompt.includes(first.attemptId) &&
        secondPrompt.includes(JSON.stringify(first.output.slice(-1200))),
      ),
      finalEvidenceOnly: Boolean(
        last &&
        last.snapshotId === state.checkSnapshot &&
        used.length === 1 &&
        used[0] === last.id,
      ),
      status: detail.status,
      outcome: detail.outcome ?? "none",
      freshness: detail.freshness,
      file: await readFile(path, "utf8"),
      writes: f.writes,
      beforeApprovalWrites,
      checks: state.evidence.length,
      passedChecks: state.evidence.filter((e) => e.passed).length,
      attempts: detail.trace.attempts.length,
      decisions:
        id === "loop" || id === "no-evidence"
          ? decisions
          : detail.trace.decisions.length,
      blocked,
      approval: state.approvals[0]?.status ?? "none",
      originalIntact:
        (await readFile(join(f.root, "repo", "app.txt"), "utf8")) === "before",
      onlyTargetChanged: changes
        .split("\n")
        .every((line) => !line || line === " M app.txt"),
    };
  } finally {
    await cleanup?.();
  }
}
