/**
 * 前后端共用的执行领域契约：Zod 负责边界校验，推导类型供编译器、引擎和 API 复用。
 * 注释描述字段语义；跨记录约束与实际执行权限仍由领域服务校验。
 */
import { z } from "zod";
import { type AnnotationDef, WorkflowOrigin } from "./annotations.mts";
import { BotTool } from "../contracts/tools.mts";
import type { EnvironmentDef, OperationDef } from "./delivery.mts";
import { type DetourExecution, DetourPolicy } from "./detours.mts";
import { ProjectRunDefaults } from "./project-options.mts";

/** 结构化配置对象；这里只校验对象形状，具体键和值由对应步骤编译器校验。 */
export const Json = z.record(z.string(), z.unknown());

/** 不经过 shell 解释的进程参数数组；首项为可执行文件，限制数量、长度并拒绝 NUL。 */
export const Argv = z
  .array(
    z
      .string()
      .max(16000)
      .refine((s) => !s.includes("\0")),
  )
  .min(1)
  .max(100);

/** 项目来源配置；本地路径和远程 Git 来源互斥，不包含运行产生的 checkout。 */
export const Source = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("local"), localPath: z.string().min(1) }).strict(),
  z
    .object({
      /** 判别联合的分支类型。 */
      kind: z.literal("remote"),
      /** 远程 Git 地址；执行时使用本机 Git 认证。 */
      remoteUrl: z.string().min(1),
      /** Git 服务商标记，generic 用于其他兼容 Git 的服务。 */
      provider: z.enum(["github", "gitlab", "generic"]),
      /** 预览时解析并固定的分支、标签或提交引用。 */
      defaultRef: z.string().min(1),
    })
    .strict(),
]);

/** 执行侧项目契约；路径可访问性、仓库根目录及提交解析由 Repository 负责。 */
export const Project = z
  .object({
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string().min(1),
    /** 面向用户展示的名称。 */
    name: z.string().min(1),
    /** 项目来源或定义来源；与运行时 checkout 分开记录。 */
    source: Source,
    /** 迁移前的项目标识，用于保留旧配置关联。 */
    legacyProjectId: z.string().optional(),
    runDefaults: ProjectRunDefaults.optional(),
  })
  .strict();

/** MCP 连接声明；只保存环境变量名称，不保存凭据值。 */
export const McpServer = z
  .object({
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    /** 面向用户展示的名称。 */
    name: z.string().min(1),
    /** stdio 启动本地进程；http 使用 Streamable HTTP。 */
    transport: z.enum(["stdio", "http"]),
    /** 可选 stdio 工作目录；省略时使用运行工作树或服务发现目录。 */
    cwd: z
      .string()
      .regex(/^(?:\/|[A-Za-z]:[\\/])/)
      .optional(),
    /** 执行命令；具体结构由当前 schema 决定。 */
    command: z.string().optional(),
    /** 传给 MCP 服务进程的参数，不经过 shell 展开。 */
    args: z.array(z.string()).default([]),
    /** HTTP MCP 服务地址；校验器拒绝 URL 用户名和密码。 */
    url: z.string().optional(),
    /** 允许传给服务的环境变量名称；不在配置中保存变量值。 */
    envNames: z.array(z.string().regex(/^[A-Z_][A-Z0-9_]*$/)).default([]),
    /** 是否启用该连接配置。 */
    enabled: z.boolean().default(true),
  })
  .strict()
  // 传输方式决定必填字段；HTTP 地址必须通过解析并排除 URL 内嵌认证信息。
  .superRefine((s, c) => {
    if (s.transport === "stdio" && !s.command)
      c.addIssue({ code: "custom", message: "stdio requires a command" });
    if (s.transport === "http") {
      try {
        const u = new URL(s.url || "");
        if (
          !["http:", "https:"].includes(u.protocol) ||
          u.username ||
          u.password
        )
          throw Error();
      } catch {
        c.addIssue({
          code: "custom",
          /** 面向用户的事件说明。 */
          message: "HTTP requires a credential-free HTTP(S) URL",
        });
      }
    }
  });

/** Skill 的执行方式；文件型内容由引擎冻结，命令与 MCP 调用走相应权限检查。 */
export const SkillExecution = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("instructions"), text: z.string().min(1) })
    .strict(),
  z.object({ kind: z.literal("file"), path: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("command"), argv: Argv }).strict(),
  z
    .object({
      /** 判别联合的分支类型。 */
      kind: z.literal("mcp"),
      /** 已配置 MCP 服务的标识。 */
      serverId: z.string(),
      /** 目标 MCP 工具名称。 */
      tool: z.string(),
      /** 传给 MCP 工具的结构化参数。 */
      arguments: Json.default({}),
    })
    .strict(),
]);

/** 智能体技能声明；缺少 execution 时，以 description 作为指令内容。 */
export const Skill = z
  .object({
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string(),
    /** 面向用户展示的名称。 */
    name: z.string().min(1),
    /** 对用途、步骤要求或验收条件的文字说明。 */
    description: z.string(),
    /** 可选执行定义；省略时按指令型 Skill 处理。 */
    execution: SkillExecution.optional(),
    /** 是否用于后续运行；省略时兼容已有启用状态。 */
    enabled: z.boolean().optional(),
    /** 仅用于展示导入来源；执行使用已复制的指令。 */
    sourcePath: z.string().optional(),
  })
  .strict();

/** 版本化智能体契约；启动运行时冻结，后续编辑不影响已有运行。 */
export const Agent = z
  .object({
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string(),
    /** 面向用户展示的名称。 */
    name: z.string().min(1),
    /** 智能体职责，注入执行上下文。 */
    purpose: z.string(),
    /** 定义或数据格式版本，具体含义由所属模型确定。 */
    version: z.number().int().positive(),
    /** 声明的工具名称；实际 MCP 访问还受 mcpBindings 约束。 */
    tools: z.array(z.string()),
    role: z.enum(["research", "fix", "review"]).optional(),
    reactTools: z.array(BotTool).max(BotTool.options.length).optional(),
    /** 可执行 Skill 的命令允许列表，由引擎匹配后再申请审批。 */
    allowlist: z.array(z.string()),
    /** 声明的上下文策略。 */
    context: z.string(),
    /** 智能体执行超时，单位为分钟，最大 60 分钟。 */
    timeout: z.number().positive().max(60),
    /** 写入策略声明；编译器检查实现步骤是否允许写工作树。 */
    writes: z.string(),
    /** 此智能体声明的技能集合。 */
    skills: z.array(Skill),
    /** 归档后不再作为新工作流的活跃定义使用。 */
    archived: z.boolean().default(false),
    /** 选择本机 Codex CLI 或 Claude Code CLI 适配器。 */
    runtime: z.enum(["codex", "claude"]).default("codex"),
    /** 可选模型名称；空字符串表示使用本机运行时默认模型。 */
    model: z.string().default(""),
    /** 允许使用的 MCP 服务和工具名称组合。 */
    mcpBindings: z
      .array(
        z
          .object({ serverId: z.string(), tools: z.array(z.string()).min(1) })
          .strict(),
      )
      .default([]),
  })
  .strict();

/** 执行引擎识别的行为类型；行为由 type/config 决定，不能从步骤 ID 推断。 */
export const StepType = z.enum([
  "ai.analysis",
  "ai.implementation",
  "ai.verification",
  "human.approval",
  "command.check",
  "command.run",
  "control.branch",
  "control.repeat",
  "control.parallel",
  "skill.run",
  "mcp.call",
  "artifact.summary",
  "remote.job",
  "deployment.apply",
  "release.apply",
  "observation.check",
]);

/** 编译后的执行步骤；配置白名单、依赖顺序和权限组合由工作流编译器检查。 */
export const Step = z
  .object({
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    /** 明确的步骤行为或事件类型。 */
    type: StepType,
    /** 面向用户的步骤标题。 */
    title: z.string().min(1),
    /** 绑定智能体的标识；非 AI 步骤可按执行契约省略。 */
    agentId: z.string().optional(),
    /** 可选步骤超时上限，执行时只能收紧绑定智能体的时间上限。 */
    timeoutMinutes: z.number().positive().max(60).optional(),
    /** 必须引用更早步骤的依赖标识，由编译器校验。 */
    dependsOn: z.array(z.string()).default([]),
    /** 步骤专属参数；执行编译器按类型拒绝未知配置键。 */
    config: Json.default({}),
    /** 步骤的能力范围，区分无能力、只读、工作树写入和命令执行。 */
    capabilityProfile: z
      .enum(["none", "read-only", "workspace-write", "commands"])
      .default("read-only"),
  })
  .strict();

/** 不可变执行契约的输入形状；schemaVersion 是数据格式版本，revision 是业务修订号。 */
export const Workflow = z
  .object({
    runKind: z.enum(["ad-hoc", "workflow"]).optional(),
    maxAssignments: z.number().int().min(1).max(8).optional(),
    flowRuntime: z.enum(["codex", "claude", "qoder"]).optional(),
    cloudTarget: z.string().optional(),
    executionMode: z.enum(["recorded", "react"]).optional(),
    detourPolicy: DetourPolicy.optional(),
    /** 执行契约格式版本；当前为 v2。 */
    schemaVersion: z.literal(2),
    provenance: WorkflowOrigin.optional(),
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string().min(1),
    /** 面向用户展示的名称。 */
    name: z.string().min(1),
    /** 用于版本冻结或并发控制的修订号，取决于所属记录。 */
    revision: z.number().int().positive(),
    /** 按执行顺序排列的步骤定义。 */
    steps: z.array(Step).max(60),
    /** 工作流绑定的智能体定义或工作台智能体配置。 */
    agents: z.array(Agent).default([]),
  })
  .strict()
  .refine(
    (w) =>
      w.executionMode === "react"
        ? w.steps.length === 0 && !w.detourPolicy
        : w.steps.length > 0,
    "ReAct requires a Bot roster without steps or detours; static workflows require steps",
  );

/** 验收条件及其实际检查命令；命令成功与业务条件通过分别记录。 */
export const Criterion = z
  .object({
    /** 稳定标识，用于关联记录；不承载执行行为。 */
    id: z.string().min(1),
    /** 对用途、步骤要求或验收条件的文字说明。 */
    description: z.string().min(1),
    /** 执行命令；具体结构由当前 schema 决定。 */
    command: z.union([Argv, z.tuple([])]).default([]),
    /** Task conditions and reusable project quality checks remain distinguishable. */
    scope: z.enum(["task", "project"]).default("task"),
    category: z
      .enum(["ui", "logic", "backend", "api", "engineering", "general"])
      .default("general"),
    methods: z
      .array(
        z.enum([
          "command",
          "e2e",
          "screenshot",
          "api",
          "unit",
          "integration",
          "review",
          "manual",
        ]),
      )
      .default(["command"]),
    origin: z.enum(["user", "task_suggestion", "project"]).default("user"),
    /** Stable recommendation slot preserves edits when a three-condition draft is re-suggested. */
    suggestionSlot: z.number().int().min(0).max(2).optional(),
    kind: z
      .enum([
        "command",
        "unit",
        "integration",
        "system",
        "e2e",
        "accessibility",
        "security",
        "performance",
      ])
      .default("command"),
    reports: z
      .array(
        z
          .object({
            path: z.string().min(1),
            format: z.enum(["junit", "json", "lcov", "text"]),
          })
          .strict(),
      )
      .max(20)
      .default([]),
    /** 是否计入最终必须通过的验收条件。 */
    required: z.boolean().default(true),
  })
  .strict();

/** A confirmed executable check can cover several conditions without duplicating execution. */
export const PlannedCheck = Criterion.pick({
  command: true,
  kind: true,
  reports: true,
})
  .extend({
    id: z.string().min(1),
    criterionIds: z.array(z.string().min(1)).min(1),
    /** Editable display name; execution remains bound to command and coverage. */
    title: z.string().max(200).optional(),
  })
  .refine(
    (check) => check.command.length > 0,
    "A planned check needs an executable command",
  );

/** 启动运行的完整请求；预览令牌绑定待确认内容，幂等键用于避免重复创建。 */
export const Criteria = z
  .array(Criterion)
  .min(1)
  .max(40)
  .superRefine((criteria, context) => {
    if (new Set(criteria.map((c) => c.id)).size !== criteria.length)
      context.addIssue({
        code: "custom",
        message: "Acceptance criterion IDs must be unique",
      });
  });
export const StartInput = z
  .object({
    /** 本次执行的任务描述。 */
    task: z.string().min(1).max(1500000),
    /** 冻结的目标项目配置。 */
    project: Project,
    /** 服务端签发的预览令牌；启动前核对内容及有效期。 */
    preflightToken: z.string(),
    /** 本次运行冻结的工作流契约。 */
    workflow: Workflow,
    /** 验收条件及各自的真实检查命令。 */
    criteria: Criteria,
    checks: z.array(PlannedCheck).max(80).default([]),
    /** 必须明确确认后才能启动真实执行。 */
    confirmed: z.literal(true),
    /** 请求幂等键；相同键不能用于不同请求内容。 */
    idempotencyKey: z.string().min(8).max(200),
    /** 显式关联的来源运行，不自动恢复或复用其副作用。 */
    sourceRunId: z.string().optional(),
    /** 本地操作者标识，不代表云端认证。 */
    userId: z.string().default("local-user"),
    /** 操作者自报的人工投入分钟数；null 表示未记录。 */
    humanMinutes: z.number().nonnegative().nullable().default(null),
  })
  .strict();

/** 从执行侧项目校验器推导类型，避免手写类型与运行时校验漂移。 */
export type ProjectDef = z.infer<typeof Project>;

/** 通过 Agent 校验并补齐默认值后的智能体类型。 */
export type ExecutionAgent = Omit<AgentDef, "runtime"> & {
  runtime: AgentDef["runtime"] | "qoder";
  cloudTarget?: string;
};
export type AgentDef = z.infer<typeof Agent>;

/** 通过 McpServer 校验并补齐默认值后的连接配置类型。 */
export type McpDef = z.infer<typeof McpServer>;

/** 编译器与执行引擎共用的步骤类型。 */
export type StepDef = z.infer<typeof Step>;

/** 通过 Workflow 校验并补齐默认值后的执行契约类型。 */
export type WorkflowDef = z.infer<typeof Workflow>;

/** 通过 StartInput 校验并补齐默认值后的启动请求类型。 */
export type InputDef = z.infer<typeof StartInput>;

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
