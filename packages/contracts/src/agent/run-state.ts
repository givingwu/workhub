/** 运行状态、事件及证据的持久化契约。 */
import { type AnnotationDef } from "./annotations.mts";
import type { InputDef, McpDef, StepDef } from "./contracts.mts";

import type { EnvironmentDef, OperationDef } from "../runtime/delivery.mts";
import type { DetourExecution } from "./detours.mts";
/** 证据结论，与执行生命周期分离；review 表示证据缺失、过期或结论不确定。 */
export type Outcome = "pass" | "fail" | "review";

/** 运行生命周期；completed 只表示执行结束，不代表验收通过。 */
export type RunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "cancelling"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

/** 持久化事件；seq 在同一次运行内递增，供 SSE 重放和客户端去重。 */
export interface Event {
  /** New events use v1; historical unversioned events remain explicitly unknown. */
  payloadVersion?: number;
  /** 所属运行标识。 */
  runId: string;
  /** 同一运行内的递增事件序号。 */
  seq: number;
  /** 明确的步骤行为或事件类型。 */
  type: string;
  /** 事件所属步骤标识，workflow 表示运行级事件。 */
  step: string;
  /** 事件发生时间，使用 ISO 时间字符串。 */
  at: string;
  /** 面向用户的事件说明。 */
  message: string;
  /** 可选结构化事件详情。 */
  payload?: unknown;
  /** 关联的步骤执行尝试标识。 */
  attemptId?: string;
}

/** 单次步骤执行记录；暂停审批保留同一尝试，结束原因与业务结论分开。 */
export interface Attempt {
  definition?: StepDef;
  pathRecorded?: boolean;
  detourNumber?: number;
  /** 稳定标识，用于关联记录；不承载执行行为。 */
  id: string;
  /** 关联的步骤标识。 */
  stepId: string;
  /** 同一步骤的执行尝试序号。 */
  attemptNo: number;
  /** 当前记录的生命周期状态；不等同于验收结论。 */
  status:
    | "running"
    | "waiting"
    | "succeeded"
    | "failed"
    | "cancelled"
    | "interrupted";
  /** 本次执行开始时间。 */
  startedAt: string;
  /** 结束时间；尚未结束时为 null。 */
  endedAt: string | null;
  /** 失败或中断时保留的错误说明。 */
  error?: string;
  /** 超时、取消等异常终止原因，区别于普通非零退出。 */
  terminationReason?: string;
  /** 本次尝试使用的上游输入引用。 */
  inputRefs: string[];
  /** 本次尝试产生的产物引用。 */
  outputRefs: string[];
}

/** 私有产物索引；读取时通过相对路径边界和内容摘要校验完整性。 */
export interface Artifact {
  /** 稳定标识，用于关联记录；不承载执行行为。 */
  id: string;
  /** 相对私有数据目录的产物路径。 */
  relativePath: string;
  /** 产物内容的 SHA-256 摘要。 */
  digest: string;
  /** 产物大小，单位为字节。 */
  size: number;
  /** 判别联合的分支类型。 */
  kind: string;
  /** 关联的步骤执行尝试标识。 */
  attemptId?: string;
  /** 记录创建时间。 */
  createdAt: string;
}

/** 真实命令采集的证据；必须关联当时的源码快照与原始产物。 */
export interface Evidence {
  kind?: string;
  reports?: {
    artifactId: string;
    format: string;
    tests: number | null;
    failures: number | null;
    skipped: number | null;
    inconclusive: boolean;
  }[];
  /** 稳定标识，用于关联记录；不承载执行行为。 */
  id: string;
  /** 关联的验收条件；聚合判断可为 null。 */
  criterionId: string;
  /** 关联的检查标识。 */
  checkId: string;
  /** 关联的步骤执行尝试标识。 */
  attemptId: string;
  /** 支持此证据的原始产物标识。 */
  artifactIds: string[];
  /** 采集证据或请求审批时的源码内容快照标识。 */
  snapshotId: string;
  /** 证据采集时间。 */
  collectedAt: string;
  /** 明确的进程参数数组，不拼接为 shell 命令。 */
  argv: string[];
  /** 命令实际执行的工作目录。 */
  cwd: string;
  /** 进程退出码；没有正常退出码时为 null。 */
  exitCode: number | null;
  /** 超时、取消等异常终止原因，区别于普通非零退出。 */
  terminationReason: string | null;
  /** 命令是否成功结束；单独为 true 不足以证明业务条件通过。 */
  passed: boolean;
  /** 保留的命令输出摘要。 */
  output: string;
}

/** 针对验收条件的判断；引用证据并明确记录原因及适用范围。 */
export interface Assessment {
  missingObservation?: "manual" | "screenshot";
  /** 稳定标识，用于关联记录；不承载执行行为。 */
  id: string;
  /** 关联的验收条件；聚合判断可为 null。 */
  criterionId: string | null;
  /** 证据判断结论，独立于执行生命周期。 */
  outcome: Outcome;
  /** 支持此次判断的证据标识。 */
  evidenceIds: string[];
  /** 判断原因。 */
  reason: string;
  /** 证据适用范围和已知限制。 */
  limitations: string[];
  /** 判断生成时间。 */
  assessedAt: string;
}

/** 一次具体操作的人工决定；摘要和源码快照变化后，旧批准不能复用。 */
export interface Approval {
  /** 稳定标识，用于关联记录；不承载执行行为。 */
  id: string;
  /** 关联的步骤标识。 */
  stepId: string;
  /** 关联的步骤执行尝试标识。 */
  attemptId: string;
  /** 绑定待批准操作内容的摘要。 */
  operationDigest: string;
  /** 采集证据或请求审批时的源码内容快照标识。 */
  snapshotId: string;
  /** 当前记录的生命周期状态；不等同于验收结论。 */
  status: "pending" | "approved" | "rejected" | "invalidated";
  /** 作出审批决定的本地操作者。 */
  actor?: string;
  /** 审批决定时间。 */
  decisionAt?: string;
  /** 审批备注。 */
  comment?: string;
}

/** 持久化运行聚合；包含冻结输入、执行游标、审批、事件和证据记录。 */
export interface RunState {
  supplements?: { criterionId: string; scenario: string; baseline: string }[];
  team?: {
    id: string;
    template: string;
    version: number;
    tools: string[];
    skills: string[];
    responsibility: string;
    createdAt: string;
  }[];
  detours?: DetourExecution[];
  detourExhausted?: boolean;
  annotations?: AnnotationDef;
  /** Append-only human observations bound to the exact frozen input and checkout. */
  manualAssessments?: {
    criterionId: string;
    outcome: "pass" | "fail";
    reason: string;
    actor: string;
    snapshotId: string;
    inputHash: string;
    at: string;
  }[];
  environments: EnvironmentDef[];
  operations: OperationDef[];
  /** 按智能体和技能标识索引的冻结文件型 Skill 内容。 */
  frozenSkills?: Record<string, string>;
  /** 工作台连接注册表，或运行启动时冻结的 MCP 服务配置。 */
  mcpServers: McpDef[];
  /** 稳定标识，用于关联记录；不承载执行行为。 */
  id: string;
  /** 逻辑项目标识，与 checkout 标识分离。 */
  projectId: string;
  /** 区分实际运行和设计示例，避免示例混入真实执行证据。 */

  /** 当前记录的生命周期状态；不等同于验收结论。 */
  status: RunStatus;
  /** 用于版本冻结或并发控制的修订号，取决于所属记录。 */
  revision: number;
  /** 记录创建时间。 */
  createdAt: string;
  /** 结束时间；尚未结束时为 null。 */
  endedAt: string | null;
  /** 创建运行时冻结的启动请求。 */
  input: InputDef;
  /** 冻结启动请求的摘要。 */
  inputHash: string;
  /** 冻结执行契约的摘要。 */
  workflowHash: string;
  /** 预览确认后固定的 Git 提交。 */
  baseCommit: string;
  /** 用于解析基础提交的 Git 引用。 */
  resolvedRef: string;
  /** 预览时源仓库是否有未提交改动；不表示已复制这些改动。 */
  dirtySource: boolean;
  /** 源仓库或受管远程镜像的本地根目录。 */
  repoRoot: string;
  /** 本次运行的隔离工作树路径；创建前为 null。 */
  worktree: string | null;
  /** 下一个待执行步骤在冻结步骤数组中的下标。 */
  cursor: number;
  /** 步骤执行尝试记录。 */
  attempts: Attempt[];
  /** 绑定操作及源码快照的人工审批记录。 */
  approvals: Approval[];
  /** 本次运行的产物索引。 */
  artifacts: Artifact[];
  /** 由真实检查命令采集的证据。 */
  evidence: Evidence[];
  /** 按验收条件计算的证据判断。 */
  assessments: Assessment[];
  /** 按 seq 排序的持久化运行事件。 */
  events: Event[];
  /** 证据判断结论，独立于执行生命周期。 */
  outcome: Outcome | null;
  /** Artifacts supporting the latest independent review; absent on unverified historical records. */
  reviewArtifactIds?: string[];
  /** 独立复核适用的源码快照；未取得有效复核时为 null。 */
  verifiedSnapshot: string | null;
  /** 检查证据适用的源码快照；命令改变源码时失效。 */
  checkSnapshot: string | null;
  /** 最近一次分析步骤生成的方案文本。 */
  plan: string;
  /** 按步骤标识索引的已完成步骤文本产出。 */
  outputs: Record<string, string>;
  /** 证据适用范围和已知限制。 */
  limitations: string[];
  /** 显式关联的来源运行，不自动恢复或复用其副作用。 */
  sourceRunId?: string;
  /** 每个复核步骤已执行的修复轮次；输入工作流保持不可变。 */
  repairRounds?: Record<string, number>;
  /** 逻辑项目与本次实际工作树之间的关联记录。 */
  checkout?: {
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: string;
    /** 逻辑项目标识，与 checkout 标识分离。 */
    projectId: string;
    /** 所属运行标识。 */
    runId: string;
    /** 本次 checkout 固定的提交。 */
    resolvedCommit: string;
    /** 本次 checkout 的工作树绝对路径。 */
    worktreePath: string;
  };
  /** 失败或中断时保留的错误说明。 */
  error?: string;
  /** 独立 AI 复核返回的结论及逐项原因。 */
  review?: import("./verification.mts").ReviewDef;
}

/** 不可自动恢复执行的终态集合；再次执行应创建新的 Run。 */
export const terminals = new Set<RunStatus>([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
]);
