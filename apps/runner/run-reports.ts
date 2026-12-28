import { terminals } from "@workhub/contracts/contracts.mts";
import type { Storage } from "@workhub/database/store.mts";
import { check } from "@workhub/providers/platform.ts";
import type { RunExecutor } from "./engine.mts";
import type { StoredRun } from "./run.types.ts";
import {
  archiveReport,
  archiveRoot,
  readVisualReport,
  reportVersion,
} from "./visual-report.ts";

import type { FlowService } from "./flow.ts";
type ReportSource = Pick<FlowService, "root" | "archives"> & {
  flow: Pick<RunExecutor, "view">;
  storage: Pick<Storage, "get" | "readArtifact">;
};
export async function ensureReport(service: ReportSource, r: StoredRun) {
  const s = await service.flow.view(r.flowId);
  const dir = archiveRoot(service.root, s, r);
  const key = dir + "/" + r.id;
  if (!service.archives.has(key)) {
    const job = archiveReport(service.root, r, s, (a) =>
      service.storage.readArtifact(a),
    ).finally(() => service.archives.delete(key));
    service.archives.set(key, job);
  }
  await service.archives.get(key);
  return dir;
}
export async function visualReport(service: ReportSource, r: StoredRun) {
  if (await reportVersion(service.root, r.id))
    return readVisualReport(service.root, r.id);
  check(
    r.autoReport &&
      terminals.has(service.storage.get(r.flowId)?.status ?? "running"),
    "ACCESS",
  );
  return readVisualReport(await ensureReport(service, r), r.id);
}
