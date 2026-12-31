import { useQuery } from "@tanstack/react-query";
import type { Run } from "@/models/Workspace.model";
import { rpc } from "@/services/WorkhubApi.service";
import { parseVisualReport } from "../utils/visual-report.util";
export function useVisualReport(owner: string, run: Run) {
  const { repo, number } = run.issue;
  return useQuery({
    enabled: !!run.visualReportVersion,
    queryKey: ["visualReport", owner, run.id, run.visualReportVersion],
    queryFn: async ({ signal }) => {
      const data = await rpc.visualReport(
        { owner, repo, number, id: run.id },
        signal,
      );
      if (
        data.archiveVersion &&
        data.archiveVersion !== run.visualReportVersion
      )
        throw Error("Report snapshot changed");
      return {
        ...parseVisualReport(data.html),
        archived: !!data.archiveVersion,
      };
    },
    retry: false,
    staleTime: 60000,
    gcTime: 60000,
  });
}
