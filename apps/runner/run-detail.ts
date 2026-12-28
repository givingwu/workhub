import { historicalPlan } from "@workhub/bots/capabilities.ts";
import { terminals } from "@workhub/contracts/contracts.mts";
import type { Storage } from "@workhub/database/store.mts";
import type { InstanceRepository } from "@workhub/providers/git/gitlab-repository.ts";
import { clean, reportFor } from "./acceptance.ts";
import type { RunExecutor } from "./engine.mts";
import { history, publicState } from "./history.ts";
import { projectRun } from "./run-projection.ts";
import type { StoredRun } from "./run.types.ts";
import { reportVersion } from "./visual-report.ts";

type DetailSource = {
  root: string;
  flow: Pick<RunExecutor, "view"> & {
    repository: Pick<InstanceRepository, "diff">;
  };
  storage: Pick<Storage, "events" | "readArtifact">;
};
export async function flowDetail(service: DetailSource, r: StoredRun) {
  const s = await service.flow.view(r.flowId);
  const timeline = publicState(s);
  const diff = s.worktree
    ? await service.flow.repository.diff(s.id, s.worktree).catch(() => null)
    : "";
  return {
    ...projectRun(r, timeline),
    plan: historicalPlan(r.plan, s.input.workflow, r.runtime),
    trace: history(timeline, service.storage.events(s.id), (artifact) =>
      service.storage.readArtifact(artifact).toString("utf8"),
    ),
    visualReportVersion:
      (await reportVersion(service.root, r.id)) ??
      (r.autoReport && terminals.has(s.status)
        ? s.revision +
          "-" +
          s.freshness +
          (r.delivery?.status === "draft" ? "-draft" : "")
        : undefined),
    report: reportFor(r, s),
    reviewNotes: (s.review?.findings ?? []).map((f) => clean(f.summary)),
    engineStatus: s.status,
    diff: diff ?? "",
    diffUnavailable: diff === null,
    assessments: s.currentAssessments,
    outcome: s.currentOutcome,
    freshness: s.freshness,
    snapshot:
      s.input.workflow.executionMode === "react" ? s.acceptanceSnapshot : null,
  };
}
