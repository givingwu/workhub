import { z } from "zod";
import { ProjectRunDefaults } from "../runtime/project-options.mts";
import { BotTool } from "../runtime/tools.mts";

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
    executableDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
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
    /** Only explicitly optional instructions may be omitted during dispatch. */
    onDemand: z.boolean().optional(),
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

/** 从执行侧项目校验器推导类型，避免手写类型与运行时校验漂移。 */
export type ProjectDef = z.infer<typeof Project>;

/** 通过 Agent 校验并补齐默认值后的智能体类型。 */
export type ExecutionAgent = Omit<AgentDef, "runtime"> & {
  runtime: import("../runtime/cloud.ts").Coordinator;
  cloudTarget?: string;
};
export type AgentDef = z.infer<typeof Agent>;

/** 通过 McpServer 校验并补齐默认值后的连接配置类型。 */
export type McpDef = z.infer<typeof McpServer>;
