import type { Input, Output } from "@workhub/contracts/api.mts";
import type { draft } from "@workhub/bots/workflow.mts";
import type {
  settings,
  RuntimeInfo,
  frozenPlan,
} from "@workhub/bots/capabilities.ts";
import type { BotEntry } from "@workhub/bots/roster.ts";
import type { planFor } from "./acceptance.ts";

export type Account = {
  provider: string;
  login: string;
  host: string;
  id: string;
};
export type Issue = Output<"issue">["issue"];
export type PreviewOptions = Pick<
  Input<"preview">,
  "criteria" | "notes" | "publishDraft" | "autoFix"
> & { lang?: string };
export type Configuration = ReturnType<typeof settings>;
export interface Publication {
  title: string;
  branch: string;
  files: string[];
  previous?: string;
  suffix?: string;
  type?: string;
  branchTitle?: string;
}
export interface Delivery {
  status: string;
  commit?: string;
  url?: string;
  reason?: string;
}
export interface Preview extends Omit<Configuration, "editor">, PreviewOptions {
  generated?: import("./automatic-plan.mts").GeneratedPlan;
  id: string;
  account: Account;
  issue: Issue;
  branch: string;
  base: string;
  runtime: string;
  workflow: string;
  runner: string;
  additional: BotEntry[];
  catalogRevision: string;
  runtimes: RuntimeInfo;
  budget: number;
  scope?: string;
  publication?: Publication;
  targetBase?: string;
  previousRun?: string;
}
export interface PendingRun extends Preview {
  policyDigest: string;
  acceptancePlan: ReturnType<typeof planFor>;
  expires: number;
  plan: ReturnType<typeof frozenPlan>;
  input: ReturnType<typeof draft>;
  preflightToken: string;
}
export interface StoredRun extends Omit<
  PendingRun,
  "input" | "preflightToken"
> {
  flowId: string;
  started: string;
  autoReport?: boolean;
  delivery?: Delivery;
  seen?: boolean;
}
export interface RunAction {
  revision?: number;
  comment?: string;
  snapshot?: string | null;
  criterionId?: string;
  outcome?: string | null;
  reason?: string;
}
