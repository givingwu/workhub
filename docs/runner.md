# 本地 Workhub 与 Flowtory

## 执行边界

浏览器只调用同源 Workhub Server。Server 通过本机 gh 或 glab 验证身份和读取权限，将运行请求交给 Runner。当前 Server 与 Runner 在同一 Node 进程。Workhub 使用单一工作区账号，Bots 的名称和指令按平台身份保存。切换账号不会在命令行注销用户，活动运行期间禁止切换。

[FlowAgent Core](../packages/flowagent/orchestrator.mts) 根据目标、候选、检查结果和未满足条件生成一次分派。[Runner](../apps/runner/engine.mts) 负责 Git、审批、工具调用和结果持久化。调度者没有工具权限。每轮可以直接选用合适的角色，最多八次分派。重复两次且无进展、仅缺人工观察或用尽预算时结束自动执行。

[FlowService](../apps/runner/flow.mjs) 将预览和议题关联到执行记录。Workhub 用 Drizzle 读写原 workhub.sqlite 索引，执行记录保留 flowtory/flowtory.sqlite 和原工作树。服务重启后执行中的任务标为中断，新版待审批可恢复。旧版 Mastra 未结束的任务标记中断并使未使用授权失效。升级前应先处理正在运行或待批准的旧任务并备份数据目录。原历史按原始快照展示。

## 账号与检查

在本机使用 gh auth login 或 glab auth login --hostname 主机名 登录。连接页会检查 glab 配置中的主机及其登录状态。选择 GitLab.com 或 Self-managed GitLab。自部署实例支持 HTTPS 域名或纯域名，不带端口、路径和凭据。切换账号后重新读取实例，无需重启。已绑定的主机随账号持久化，后续 CLI 默认主机变化不会改变运行归属。

GitLab 预览要求匹配实例的 HTTPS Git 权限。工作台对该仓库使用限定主机的 glab Git 凭据助手，禁用 HTTP 重定向，校验镜像远端，避免全局 SSH 改写影响目标地址。顶部可粘贴多层子组的 /-/issues/ 或 /-/work_items/ 链接，只有能通过议题 API 校验的工作项才可打开。

本地可信配置文件为 WORKHUB_HOME 下的 checks.json，默认路径是 ~/.workhub/checks.json。顶层键是完整议题 URL。每个条目包含 criteria 字符串数组和 checks 数组。各项检查指定 id、criterionIds、command 参数数组和 kind。只有预览中的条件及顺序与配置完全相同才加载命令。界面不接受任意命令。确认启动即授权运行预览列出的检查。运行前请检查命令和仓库来源。补充指令、议题文本和模型输出不会自行转化为命令。未配置检查的任务可记录人工观察，引擎仍按自身策略判断总体结果。

示例回归脚本见 [vue-mfe #8](../examples/vue-mfe-8/check.cjs)。该检查读取工作树的真实源码，隔离模拟模块加载、配置与类型工具，断言自定义斜线、默认点号、多字符分隔符三种调用。使用 Node 的只读文件权限执行，未运行目标仓库的安装脚本或完整测试套件。

## 未来云端接入

[传输接口](../apps/runner/transport.mjs) 的版本 1 请求含 requestId、runner、op、args。平台读取、运行环境、预览和运行生命周期操作走进程内 JSON 请求。账号绑定和本地索引仍由同进程访问。目前没有开放网络 RPC。切换到云端前需增加工作区身份、Runner 双向认证、服务端任务归属、持久化去重、租约与取消回执。远程 Runner 需要独立验证请求权限、审批操作摘要、工作树与命令配置。Git 凭据和本机模型凭据应保留在 Runner。

## Bots 与执行记录

Bots 页的三个角色分别用于分析、修复与独立复核。名称和指令按实例与账号保存，修改会递增对应版本。启动时校验最新版本，已生成的预览若过期，请重新预览。FlowAgent 从冻结的候选中直接选择执行者。仅 Fix 可在单次审批后写入隔离工作树。更改指令无法启用额外工具。

工作流快照保存各角色的 ID、版本、指令、运行环境、权限、工具与预算。预留 Skills、MCP 绑定和多个候选的数据结构。P0 没有编辑这些扩展能力的入口。执行时间线按决策事件和动态分派 ID关联任务、实际尝试、审批与证据。审批前和拒绝后都不会凭空产生写入尝试。打开任务可查看该次差异、检查快照、事件类型和产物编号。旧记录优先从冻结工作流还原。

历史回读只采用当时保存的候选与工作流字段。旧记录中的集成工具配置不足以证明当时的网关权限或运行环境可用性，界面将缺失项标为「未记录」。时间线的「输入摘要与引用」列出分派时的快照、任务、验收条件和产物引用，引用本身不证明 Bot 读取了文件。关联检查可跳回对应尝试，核查证据编号、退出码和当次快照。单次差异超过 100000 字节、产物缺失或校验失败时，时间线会显示具体原因。变更页下载的是当前 Run 工作树的累计差异。

## P1 自定义 Bot

在 Bots 的角色分组中新增 Bot，选择该角色的默认项后保存。初始绑定为内置 Bot。保存使用账号独立的配置修订号，冲突时需重新加载。更改指令、名称、Runtime、启用状态、Skill 或 MCP 会更新相应 Bot 的版本。停用或删除默认项后需明确重新绑定。验证旧预览时比较保存的配置修订号，已启动的 Run 继续读取原快照。

FlowAgent 默认使用本机 Codex 决策，可在设置中为当前账号选择 Claude Code。修改主调度后需要重新预览，在途运行保留启动时的配置。Research、Fix 和 Review 各保留一个默认绑定，Fix 可同时提供多个候选，支持 Codex CLI 和 Claude Code。预览和启动会检测所需 CLI 的安装及登录状态。Skill 提供引用证据和回归分析两组指令。受控 MCP 目录提供只读的 `workhub.node_version`，返回运行 Runner 的 Node 版本。调用由原 Flowtory 网关核对绑定和只读声明。可在每次尝试的「日志与产物」核对加载的 Skill 和实际调用的工具及结果。

### 多候选分派

默认加入当前账号已启用、与默认 Fix 同为 Codex 且 Skills 和 MCP 配置相同的自定义 Fix。Research 和 Review 保留单一绑定。若希望限定某个议题的候选，在本机 `checks.json` 对应议题的条目中添加 `"additionalBotIds": ["bot-…", "bot-…"]`，填入当前账号已有且启用的额外 Bot ID。该数组覆盖自动扩展范围，空数组表示仅保留三个绑定。不要重复列出已绑定的 Bot。预览核对候选、版本和权限，候选缺失或配置改变时修正配置并重新预览。省略该字段即可恢复默认范围，已启动的 Run 保持原快照。

FlowAgent 在原 ReAct 循环中结合议题、基准提交的技术栈线索、冻结能力及当前检查记录串行选人。执行时间线中展开分派，点击检查证据可定位到当次尝试。评估前单独记录各任务可接受的执行者，不向模型提供预期答案。系统检查与人工审批不计入 Bot 选人次数。

运行 `pnpm test` 检查配置、审批和证据，运行 `pnpm test:browser` 检查演示工作台交互、预取、骨架屏和错误恢复。真实 CLI 联调请使用独立 WORKHUB_HOME，复制已审核的 checks.json 后再预览。

<a id="delivery"></a>

## 验收报告与草稿交付

在议题的「验收」页按 Run 查看基准检查、复测、复核意见和证据编号，下载独立 HTML。运行记录保存在本机。工作树变化后原始结果保留，当前结论会标明失效。报告和日志只在可信环境下查看，分享前请复核敏感信息。

草稿是可选授权。在本机 WORKHUB_HOME 的 checks.json 中配置完整 Issue URL、每条验收条件对应的步骤、检查、可公开的范围和精确文件名。命令数组不经过 shell，示例中的绝对路径需要替换为实际位置。以下示例检查组件方法，使用模拟的 Vue 引用。它不覆盖排序和完整应用交互。

```json
{
  "https://github.com/givingwu/vue-virtualized-table/issues/16": {
    "scope": "Body scroll events only. Mocked Vue refs. No sorting or full application tests.",
    "delivery": {
      "title": "Emit body scroll offsets from the virtualized table",
      "files": ["src/index.jsx"]
    },
    "criteria": [
      "Body scroll events preserve offsets",
      "Resizing emits no scroll event"
    ],
    "steps": [
      [
        "Scroll the body and header separately",
        "Check the body payload and explicit zero values"
      ],
      ["Call onFullTableResize and check notifications and virtual row updates"]
    ],
    "checks": [
      {
        "id": "scroll",
        "criterionIds": ["AC-1"],
        "kind": "unit",
        "command": [
          "node",
          "--permission",
          "--allow-fs-read=./src/index.jsx",
          "--allow-fs-read=/path/to/workhub/examples/dispatch/scroll.cjs",
          "/path/to/workhub/examples/dispatch/scroll.cjs"
        ]
      },
      {
        "id": "resize",
        "criterionIds": ["AC-2"],
        "kind": "unit",
        "command": [
          "node",
          "--permission",
          "--allow-fs-read=./src/index.jsx",
          "--allow-fs-read=/path/to/workhub/examples/dispatch/resize.cjs",
          "/path/to/workhub/examples/dispatch/resize.cjs"
        ]
      }
    ]
  }
}
```

在启动抽屉中选择草稿，核对预览。仅对允许触发 CI 的仓库授权，提前检查流水线是否包含部署、发布包或外部通知。确认后，原 ReAct 引擎先检查基准，再按审批执行修改。独立复核和复测通过后，Runner 用临时 Git 索引创建提交，保留验收工作树，推送到 workhub/issue-编号 并创建 GitHub Draft PR 或 GitLab Draft MR。草稿描述公开范围、条件、提交和运行 ID，不上传原始日志。

后续 Run 可明确授权续接该账号同一草稿，必须以已登记提交为父提交并校验远端现状。已被人工修改的草稿描述、目标分支变更、未知远端结果或外部提交均需要人工核对。重启不重放推送。默认本地任务不因配置文件存在而发布。

## Qoder Cloud Agents (optional)

Use a dedicated Qoder agent with no tools, skills, MCP or subagents and an isolated environment. Supply `WORKHUB_QODER_TOKEN` (Qoder PAT), `WORKHUB_QODER_AGENT_ID` and `WORKHUB_QODER_ENVIRONMENT_ID` to the server process at startup through your secret manager. Keep credentials out of repository files. Restart Workhub and open Settings → General → FlowAgent runtime → Cloud services → Qoder Cloud Agents → Connect and enable. Demo mode simulates this connection.

Workhub checks the agent and environment before selecting Qoder for this workspace. The run preview pins the target and agent version. Each dispatch uses a fresh [Qoder session](https://docs.qoder.com/cloud-agents/api/sessions/create) and reads its [events](https://docs.qoder.com/cloud-agents/api/sessions/events/list). The coordinator must return a JSON decision. Workhub validates the decision locally and keeps Bot execution, Git and approval controls local.

Issues, notes, criteria, Bot instructions, execution history and check output can contain sensitive information and source code. Only enable this for data approved for Qoder. Dispatches can incur charges. Cancellation and archiving are best effort. Check Qoder for remaining sessions after network failures. Select a local CLI for future runs to stop using the cloud. Existing runs retain their pinned runtime.
