import type { T, State } from "../models/Workspace.model";
export const message = (code: string, t: T) =>
  ({
    CLOUD_AUTH: t(
      "密钥验证失败，请检查服务商与密钥。",
      "Check the provider and API key.",
    ),
    CLOUD_UNAVAILABLE: t(
      "模型请求失败，请检查模型 ID、额度、网络与 JSON 输出能力。",
      "Check the model ID, quota, connection and JSON support.",
    ),
    CLOUD_CONFIG: t(
      "模型配置不可用，请重新添加或切换运行环境。",
      "Model configuration unavailable. Add it again or switch runtimes.",
    ),
    CLOUD_POLICY: t(
      "云端模型仅可用于无工具的主调度。",
      "Cloud models can only coordinate without tools.",
    ),
    QODER_CONFIG: t(
      "请检查服务端的云端智能体配置并重新预览。",
      "Check the server's cloud agent configuration and preview again.",
    ),
    QODER_POLICY: t(
      "请使用无工具、技能、MCP、子代理和挂载资源的独立云端智能体。",
      "Use an isolated cloud agent without tools, skills, MCP, subagents or mounted resources.",
    ),
    QODER_AUTH: t(
      "云端智能体认证失败，请检查服务端授权。",
      "Cloud agent authentication failed. Check server permissions.",
    ),
    QODER_UNAVAILABLE: t(
      "云端智能体服务暂不可用，请检查网络和配置。",
      "Cloud agent unavailable. Check connectivity and configuration.",
    ),
    PICKER: t(
      "无法打开目录选择器。请在桌面环境运行，Linux 需安装 Zenity。",
      "Cannot open the folder picker. Use a desktop session with Zenity on Linux.",
    ),
    FOLDER: t(
      "目录不可访问，请检查权限或重新选择目录。",
      "Check permissions or choose the folder again.",
    ),
    ACCOUNT_MISMATCH: t(
      "本机 CLI 当前登录的账号与记录不符，请先在 CLI 切换账号。",
      "Switch to the saved identity in your local CLI first.",
    ),
    PLAN_UNSUPPORTED: t(
      "暂无可分析的 JS、TS、React 或 Vue 源码，或仓库超出当前自动验收范围。未启动运行。",
      "Unsupported source layout or size. No run was started.",
    ),
    PLAN_INVALID: t(
      "无法同时验证任务目标和原有行为。请补充可观察的预期结果后重试。",
      "Could not verify the requested change with a passing control. Clarify expected behavior and try again.",
    ),
    DRAFT_TITLE: t(
      "交付标题不符合 commitlint 规则。请检查类型、范围与简述后重新预览。",
      "Draft title failed commitlint. Check the type, scope and subject, then preview again.",
    ),
    DRAFT_PLAN: t(
      "请核对本机 checks.json 中的草稿标题、范围和文件。每条验收条件都需与配置顺序一致，并包含步骤和检查。",
      "Check the draft title, scope and files in checks.json. Match each criterion in order and include steps and checks.",
    ),
    DRAFT_PERMISSION: t(
      "当前账号不能推送到该仓库，请检查仓库权限或切换账号。",
      "Check your push access or switch accounts.",
    ),
    EXISTS: t(
      "已有任务分支或草稿，请先到仓库核对。",
      "Check the existing task branch or draft in the repository.",
    ),
    BOT_POOL: t(
      "额外候选 Bot 已停用、缺失或重复。请核对 Bots 和本机 checks.json 中的 additionalBotIds。",
      "An extra Bot is disabled, missing or duplicated. Check Bots and additionalBotIds in checks.json.",
    ),
    BOT_POLICY: t(
      "只允许已许可的 Skill 与只读 MCP 工具，请检查绑定。",
      "Select only approved skills and read-only MCP tools.",
    ),
    BOT_MCP: t(
      "无法使用 workhub.node_version，请检查 Runner 安装后重试。",
      "Check the Runner installation for workhub.node_version and retry.",
    ),
    BOT_STALE: t(
      "配置已被修改，请重新加载后再编辑。",
      "Configuration changed. Reload before editing.",
    ),
    TimeoutError: t(
      "请求超时，请检查连接并重试。",
      "Request timed out. Check your connection and retry.",
    ),
    TypeError: t(
      "无法连接本地工作台，请检查服务后重试。",
      "Cannot reach Workhub. Check the service and retry.",
    ),
    BOT_DISABLED: t(
      "已停用，启用后才能执行。",
      "Disabled. Enable this Bot to run it.",
    ),
    BOT_BINDING: t(
      "默认 Bot 已停用或删除，请在 Bots 中重新指定默认项。",
      "Default Bot disabled or deleted. Choose another default in Bots.",
    ),
    CLAUDE_MISSING: t(
      "未安装 Claude Code，请安装或切换为 Codex。",
      "Install Claude Code or switch to Codex.",
    ),
    CLAUDE_LOGIN: t(
      "请运行 claude auth login 或切换为 Codex。",
      "Run claude auth login or switch to Codex.",
    ),
    INVALID_RESPONSE: t(
      "服务返回的数据格式异常，请重新加载。",
      "Unexpected server response. Please reload.",
    ),
    HOST: t(
      "只填写主机名或 HTTPS 实例地址，不含路径、账号、参数或端口。",
      "Use a hostname or HTTPS origin without credentials, path, port or query.",
    ),
    GITLAB_AUTH: t(
      "请先用 glab 登录此实例，并检查 API 主机和 HTTPS 配置。",
      "Sign into this instance with glab and verify its API host and HTTPS settings.",
    ),
    AUTH: t(
      "请在本机登录 CLI 或重新绑定账号",
      "Sign into the CLI or reconnect",
    ),
    ACCESS: t("无法加载，请检查仓库权限", "Check repository permissions"),
    LINK: t(
      "请粘贴当前主机的 HTTPS 仓库或议题链接，不含凭据或参数",
      "Use an HTTPS repository or issue URL on this host without credentials or parameters",
    ),
    AGY_MISSING: t(
      "未找到 AGY，请检查 Runner 的 PATH 或 ~/.local/bin",
      "AGY not found. Check runner PATH or ~/.local/bin.",
    ),
    AGY_LOGIN: t(
      "无法获取 AGY 模型，请检查网络并运行 agy login 后重试",
      "Cannot list AGY models. Check connectivity and run agy login.",
    ),
    AGY_FAILED: t(
      "AGY 调度失败，请检查登录状态和 CLI 版本",
      "AGY dispatch failed. Check sign-in and CLI version.",
    ),
    AGY_TIMEOUT: t("AGY 调度超时", "AGY dispatch timed out"),
    CODEX_MISSING: t(
      "本机找不到 Codex CLI，请检查安装和 Runner 路径",
      "Codex CLI is unavailable. Check installation and runner PATH.",
    ),
    CODEX_LOGIN: t(
      "Codex 未登录，请在 Runner 上运行 codex login 后重试",
      "Codex requires sign-in. Run codex login and retry.",
    ),
    BOT_CONFIG: t(
      "检查 Bots 的名称与角色指令，指令不能为空",
      "Check Bot names and provide non-empty instructions.",
    ),
    BOT_RESEARCH: t(
      "Research 缺少角色指令，请在 Bots 中补充",
      "Configure Research in Bots.",
    ),
    BOT_FIX: t("Fix 缺少角色指令，请在 Bots 中补充", "Configure Fix in Bots."),
    BOT_REVIEW: t(
      "Review 缺少角色指令，请在 Bots 中补充",
      "Configure Review in Bots.",
    ),
    WORKFLOW: t(
      "工作流预检失败，请检查 Runner 的 checks.json 和 Bot 权限",
      "Preflight failed. Check runner checks.json and Bot permissions.",
    ),
    BOT: t(
      "请在设置中检查 FlowAgent 和各 Bot 的运行环境",
      "Check the FlowAgent and Bot runtimes in Settings",
    ),
    GIT: t(
      "无法为分析、修复和复核准备工作树。请检查 Git HTTPS 仓库读取权限和默认分支，再重新预览。",
      "Research, Fix and Review need a checkout. Check Git HTTPS read access and the default branch, then preview again.",
    ),
    ACTIVE: t(
      "已有活动运行，请先查看或停止",
      "View or stop the active run first",
    ),
    STALE: t(
      "快照已变化或已过期，请重新预览",
      "Snapshot changed or expired. Preview again",
    ),
    RUNTIME: t(
      "请检查所选 CLI 的登录状态和模型可用性",
      "Check CLI sign-in and model availability",
    ),
    RESTART: t(
      "服务重启，操作结果待核实",
      "Service restarted. Check the last action",
    ),
    STOP: t("用户已停止，请核对最后一步", "Stopped. Check the last action"),
    REJECT: t("已拒绝，未应用此补丁", "Rejected. Patch skipped"),
    BUDGET: t("已达执行上限", "Execution limit reached"),
    REVIEW: t("缺少当前快照复核", "Current snapshot needs review"),
    BLOCKED: t("没有合规的下一步", "No allowed next step"),
    CRITERIA: t("请填写 1 至 30 条验收条件", "Provide 1–30 criteria"),
    RUNNER: t(
      "请检查本机 CLI 与运行记录",
      "Check the local CLI and run history",
    ),
  })[code] ||
  t("操作失败，请检查本地服务后重试", "Check local service and retry");
export function status(
  r: Pick<State, "seen" | "status" | "step" | "outcome"> | undefined,
  t: T,
) {
  return !r
    ? t("暂无运行", "No runs")
    : r.seen
      ? t("上次运行已查看", "Viewed")
      : {
          approval: t("等待审批", "Approval required"),
          running: t("正在执行", "Running") + " · " + r.step,
          review:
            r.outcome === "pass"
              ? t("验收通过", "Passed")
              : r.outcome === "fail"
                ? t("验收未通过", "Failed")
                : t("待复核", "Review result"),
          interrupted: t("执行中断", "Interrupted"),
          rejected: t("已拒绝", "Declined"),
          failed: t("执行失败", "Failed"),
        }[r.status] || r.status;
}
