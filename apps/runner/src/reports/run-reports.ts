import { basename } from "node:path";
import { terminals } from "@workhub/contracts";
import type { Storage } from "@workhub/database/store";
import { check } from "@workhub/providers";
import type { RunExecutor } from "../execution/engine.mts";
import type { StoredRun } from "../run.types.ts";
import {
  archiveReport,
  archiveRoot,
  readVisualReport,
  reportVersion,
} from "./visual-report.ts";

import type { FlowService } from "../execution/flow.ts";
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
    return { html: await readVisualReport(service.root, r.id) };
  check(
    r.autoReport &&
      terminals.has(service.storage.get(r.flowId)?.status ?? "running"),
    "ACCESS",
  );
  const dir = await ensureReport(service, r);
  return {
    html: await readVisualReport(dir, r.id),
    archiveVersion: basename(dir),
  };
}
