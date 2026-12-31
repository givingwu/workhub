/**
 * 前后端共用的执行领域契约：Zod 负责边界校验，推导类型供编译器、引擎和 API 复用。
 * 注释描述字段语义；跨记录约束与实际执行权限仍由领域服务校验。
 */
import { coordinator } from "../runtime/cloud.ts";
import { z } from "zod";
import { WorkflowOrigin } from "./annotations.mts";
import { DetourPolicy } from "./detours.mts";
import { Agent, Argv, Json, Project } from "./execution-inputs.ts";
import { autonomousAssignments } from "../runtime/tools.mts";
export * from "./execution-inputs.ts";
export * from "./run-state.ts";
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
    maxAssignments: z
      .number()
      .int()
      .min(1)
      .max(autonomousAssignments)
      .optional(),
    writeFiles: z.array(z.string().min(1)).min(1).max(100).optional(),
    flowRuntime: z.optional(coordinator),
    guidance: z
      .object({
        instructions: z.string().max(1000),
        skills: z
          .array(
            z
              .object({
                id: z.string().regex(/^pstack:[\w-]+$/),
                text: z.string().min(1).max(60000),
              })
              .strict(),
          )
          .max(12),
      })
      .strict()
      .optional(),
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
    requireScreenshot: z.boolean().optional(),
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

/** 编译器与执行引擎共用的步骤类型。 */
export type StepDef = z.infer<typeof Step>;

/** 通过 Workflow 校验并补齐默认值后的执行契约类型。 */
export type WorkflowDef = z.infer<typeof Workflow>;

/** 通过 StartInput 校验并补齐默认值后的启动请求类型。 */
export type InputDef = z.infer<typeof StartInput>;
