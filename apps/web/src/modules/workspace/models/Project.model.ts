import type { Result } from "@/services/WorkhubApi.service";
export type Project = Exclude<Result<"projects">[number], string>;
