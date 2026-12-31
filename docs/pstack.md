# 在 Workhub 使用 pstack

进入 **Bots → 选择 Bot → 高级设置**，在「搜索能力」输入 `pstack`。勾选并保存后，技能进入该 Bot 的候选列表。FlowAgent 根据当前任务和上轮证据，每次分派选择 0 至 3 个，Runner 只注入选中的可选指令，保留必需指令。取消勾选并保存即可停用。Demo 可以体验配置流程，实际执行需要本地 Codex CLI 或 Claude Code。

内置 60 个技能，每个 Bot 沿用最多 12 个技能的限制。新团队按角色预置候选技能。已有 Bot 保持原配置，无需全局安装插件。

例如，给处理缺陷的 Bot 选中 `poteto-mode`，在 Issue 中写明复现条件，并要求它参考 `skills/poteto-mode/playbooks/bug-fix.md`，列出复现证据和验证结果。

## 运行范围

- Workhub 用 `pstack:<目录名>` 标识内置技能，与本机同名技能分开。预览冻结指令和资源版本。资源版本变化后需要重新预览。
- 实际加载任一内置技能后，Bot 可通过只读工具 `read_pstack` 查阅整套已登记的 Markdown，包括 22 份 Playbook。省略 `path` 可列出目录。读取其他技能文档不会为 Bot 绑定该技能或增加操作权限。
- 仍由 Workhub 控制文件写入、命令和审批。不会自动执行附带脚本、安装依赖或启用 Cursor 专属命令、浏览器、子代理。依赖这些能力的步骤可能无法执行。
- 上游文件保持原样。加载 `make-bot-ui` 时，适配器把文档中的示例认证头占位符改写为文字说明，避免触发敏感信息过滤。

## 来源与更新

当前版本为 [cursor/plugins 的 pstack 0.15.51](https://github.com/cursor/plugins/tree/af458a9b16b38f5777f6961c27cd628910380dfa/pstack)，保留 [MIT 许可](../vendor/pstack/LICENSE)。

从同一上游提交完整替换 `vendor/pstack` 中的 `skills/`、`agents/`、`.cursor-plugin/`、`docs/guide/*.md`、`README.md` 和 `LICENSE`。审核新增指令及依赖后，执行 `node scripts/index-pstack.ts <40位提交SHA>` 更新 Markdown 校验清单。用 `node --test tests/pstack.test.ts` 核对技能、手册数量和读取权限。更新后重启服务。

## FlowAgent 与团队

在 Bots 顶部设置调度指令并选择 Research、Fix、Review 的默认成员。要增加候选人，在对应角色下新建并命名 Bot，再回顶部选中。下方的保存按钮会一起提交成员、调度指令和技能。已有运行继续使用预览时的配置。

打开 FlowAgent 的 pstack Skills，按需选择或点击「加入推荐技能」。推荐组合覆盖检验假设、拆分任务、控制上下文和核查证据。每次调度会附带选中技能的正文，使用云端运行时也会发送这些内容。协调器保持只读，不获得执行 Bot 的工具和参考文档读取权限。依赖专属工具的步骤仅供调度参考。

工厂总览展示运行的成员分派顺序，实时工作台和「需要你」按当时的任务记录显示成员。历史记录缺少分派证据时不推断成员。技能加载事件仅证明指令已传入，实际采用情况需要核对分派理由、工具记录和产物。
