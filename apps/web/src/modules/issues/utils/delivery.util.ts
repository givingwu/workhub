import type { Run } from "@/models/Workspace.model";

export function isDelivering(run: Run) {
  const status = run.delivery?.status;
  return status === "checking" || status === "pushing" || status === "creating";
}
