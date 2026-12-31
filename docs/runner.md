# 本地 Workhub 与 Flowtory

## 执行边界

浏览器只调用同源 Workhub Server。Server 通过本机 gh 或 glab 验证身份和读取权限，将运行请求交给 Runner。当前 Server 与 Runner 在同一 Node 进程。Workhub 使用单一工作区账号，Bots 的名称和指令按平台身份保存。切换账号不会在命令行注销用户，活动运行期间禁止切换。

[FlowAgent Core](../packages/agent/src/flowagent/orchestrator.mts) 根据目标、候选、检查结果和未满足条件生成一次分派。[Runner](../apps/runner/src/execution/engine.mts) 负责 Git、审批、工具调用和结果持久化。调度者没有工具权限。逐步审批模式和启动时授权文件范围的草稿模式默认都最多分派十三次。重复两次且无进展、仅缺人工观察或用尽预算时结束自动执行。

[FlowService](../apps/runner/src/execution/flow.ts) 将预览和议题关联到执行记录。Workhub 用 Drizzle 读写原 workhub.sqlite 索引，执行记录保留 flowtory/flowtory.sqlite 和原工作树。服务重启后执行中的任务标为中断，新版待审批可恢复。旧版 Mastra 未结束的任务标记中断并使未使用授权失效。升级前应先处理正在运行或待批准的旧任务并备份数据目录。原历史按原始快照展示。

## 账号与检查

在本机使用 gh auth login 或 glab auth login --hostname 主机名 登录。连接页会检查 glab 配置中的主机及其登录状态。选择 GitLab.com 或 Self-managed GitLab。自部署实例支持 HTTPS 域名或纯域名，不带端口、路径和凭据。切换账号后重新读取实例，无需重启。已绑定的主机随账号持久化，后续 CLI 默认主机变化不会改变运行归属。

GitLab 预览要求匹配实例的 HTTPS Git 权限。工作台对该仓库使用限定主机的 glab Git 凭据助手，禁用 HTTP 重定向，校验镜像远端，避免全局 SSH 改写影响目标地址。顶部可粘贴多层子组的 /-/issues/ 或 /-/work_items/ 链接，只有能通过议题 API 校验的工作项才可打开。

### 自动生成验收方案

没有匹配的本机配置时，在真实议题中点击「授权并自动运行」。FlowAgent 使用 Codex 或 Claude 分析议题、补充说明和固定基准上的源码。仅在允许模型处理这些数据时启动。当前支持 src、lib、packages 下最多 160 个 JS、MJS、TS、MTS、JSX、TSX、Vue 或 CSS 文件，源码总计不超过 16 万字符。授权覆盖本次选定的最多 6 个已有源文件。验收条件和范围将随草稿公开。

启动前浏览器在当前标签页保存请求 ID。响应丢失后，回到启动页或刷新该标签页即可按 ID 查询，查询不会触发新的写入。服务端按账号、仓库和议题隔离请求，保存请求摘要及 Run ID。规划中返回等待状态。已结束的 Run 也可找回。服务重启后若只有请求记录而尚未创建 Run，需要重新授权。

FlowAgent 结合 Issue 标签和内容选择验收策略。新功能验证未实现的公开行为及原有用法，缺陷修复先复现问题，界面变更需浏览器观测。提取函数时，行为用例在改前和改后都应通过，额外用语法树验证新函数的声明和调用。性能用例限 QuickJS 可计数的操作，要求相同输出下的操作次数下降。纯研究任务、不可量化的目标和其他重构方式不在自动交付范围内。

每条条件对应一个测试。生成的脚本和预期值保存在本机 Run 中，不提交到目标仓库。纯逻辑测试在独立的 QuickJS WASM 环境中加载源码，支持同步 ES 模块和有界的 Promise 微任务，可使用内置 Vue 2.7、Vue Router 3.6 和 path-to-regexp 3.3。其他依赖可使用模拟模块，范围说明会列出模拟项。测试不能访问宿主命令、网络或浏览器，不安装目标项目依赖。TypeScript 经 esbuild 转译后运行，不执行项目插件，不替代目标项目的类型检查。

### 浏览器组件验收

首次使用运行 `pnpm exec playwright install chromium`。FlowAgent 识别 JSX、TSX、Vue 单文件组件及使用 DOM 的源码。它从仓库选择入口并生成挂载脚本、样例数据、点击顺序和逐项预期。Runner 只使用自带的编译器和依赖打包源码。每个场景在独立的 Chromium 实例中执行，禁用外部网络和 Service Worker。浏览器中实际挂载组件，Playwright 负责点击和读取文本、数量、输入值、可见性、选中状态、元素尺寸、顶部位置、滚动高度或滚动偏移量。未命中操作目标、页面错误、结果不符或缺失有效截图都会阻止交付。验收报告按条件保存同尺寸的基准与复测截图。

当前运行环境提供 React 19、Vue 2.7 JSX 和 Vue 3 单文件组件，支持普通 CSS。依赖未收录的第三方库、预处理器、真实登录、后端数据或多页面路由时，请使用下文的可信本机配置。组件验收覆盖挂载场景，不代表部署环境、整站或真机验收。

除函数提取使用单独的结构检查外，行为基准必须同时出现未满足的目标和通过的兼容用例。冻结前额外在内存中试验候选修复，所有用例都必须在候选上通过。试验改动随即丢弃，不写入工作树，也不交给 Fix Bot。方案验证最多尝试三次，无法复现时停止。冻结测试和文件清单后才允许修复。复测或独立复核未通过时不能发布。若同一 GitHub 工作流包含 pull_request 和 npm、pnpm 或 yarn 的 publish 命令，自动方案会附加 `[skip ci]` 以减少误发包风险。该标记也会跳过常规检查，无法保证阻止所有外部工作流。

### 手动配置

如需自定义命令或使用其他技术栈，可提供本地可信配置。配置文件为 WORKHUB_HOME 下的 checks.json，默认路径是 ~/.workhub/checks.json。顶层键是完整议题 URL。每个条目包含 criteria 字符串数组和 checks 数组。各项检查指定 id、criterionIds、command 参数数组和 kind。只有预览中的条件及顺序与配置完全相同才加载命令。界面不接受任意命令。确认启动即授权运行预览列出的检查。运行前请检查命令和仓库来源。补充指令、议题文本和模型输出不会自行转化为命令。

示例回归脚本见 [vue-mfe #8](../examples/vue-mfe-8/check.cjs)。该检查读取工作树的真实源码，隔离模拟模块加载、配置与类型工具，断言自定义斜线、默认点号、多字符分隔符三种调用。使用 Node 的只读文件权限执行，未运行目标仓库的安装脚本或完整测试套件。

## 未来云端接入

[传输接口](../apps/runner/src/transport/transport.ts) 的版本 1 请求含 requestId、runner、op、args。平台读取、运行环境、预览和运行生命周期操作走进程内 JSON 请求。账号绑定和本地索引仍由同进程访问。目前没有开放网络 RPC。切换到云端前需增加工作区身份、Runner 双向认证、服务端任务归属、持久化去重、租约与取消回执。远程 Runner 需要独立验证请求权限、审批操作摘要、工作树与命令配置。Git 凭据和本机模型凭据应保留在 Runner。

## Bots 与执行记录

Bots 页的三个角色分别用于分析、修复与独立复核。名称和指令按实例与账号保存，修改会递增对应版本。启动时校验最新版本，已生成的预览若过期，请重新预览。FlowAgent 从冻结的候选中直接选择执行者。只有 Fix 可以写入隔离工作树。草稿运行可在启动时授权指定文件，其他运行仍逐步审批。更改指令无法启用额外工具。

工作流快照保存各角色的 ID、版本、指令、运行环境、权限、工具与预算。预留 Skills、MCP 绑定和多个候选的数据结构。P0 没有编辑这些扩展能力的入口。执行时间线按决策事件和动态分派 ID关联任务、实际尝试、审批与证据。审批前和拒绝后都不会凭空产生写入尝试。打开任务可查看该次差异、检查快照、事件类型和产物编号。旧记录优先从冻结工作流还原。

历史回读只采用当时保存的候选与工作流字段。旧记录中的集成工具配置不足以证明当时的网关权限或运行环境可用性，界面将缺失项标为「未记录」。时间线的「输入摘要与引用」列出分派时的快照、任务、验收条件和产物引用，引用本身不证明 Bot 读取了文件。关联检查可跳回对应尝试，核查证据编号、退出码和当次快照。单次差异超过 100000 字节、产物缺失或校验失败时，时间线会显示具体原因。变更页下载的是当前 Run 工作树的累计差异。

## P1 自定义 Bot

在 Bots 的角色分组中新增 Bot，选择该角色的默认项后保存。初始绑定为内置 Bot。保存使用账号独立的配置修订号，冲突时需重新加载。更改指令、名称、Runtime、启用状态、Skill 或 MCP 会更新相应 Bot 的版本。停用或删除默认项后需明确重新绑定。验证旧预览时比较保存的配置修订号，已启动的 Run 继续读取原快照。

FlowAgent 默认使用本机 Codex 决策，可在设置中为当前账号选择 Claude Code 或 AGY。修改主调度后需要重新预览，在途运行保留启动时的配置。Research、Fix 和 Review 各保留一个默认绑定，Fix 可同时提供多个候选，支持 Codex CLI 和 Claude Code。预览和启动会检测所需 CLI 的安装及登录状态。Skill 提供引用证据和回归分析两组指令。受控 MCP 目录提供只读的 `workhub.node_version`，返回运行 Runner 的 Node 版本。调用由原 Flowtory 网关核对绑定和只读声明。可在每次尝试的「日志与产物」核对加载的 Skill 和实际调用的工具及结果。

### 多候选分派

默认加入当前账号已启用、与默认 Fix 同为 Codex 且 Skills 和 MCP 配置相同的自定义 Fix。Research 和 Review 保留单一绑定。若希望限定某个议题的候选，在本机 `checks.json` 对应议题的条目中添加 `"additionalBotIds": ["bot-…", "bot-…"]`，填入当前账号已有且启用的额外 Bot ID。该数组覆盖自动扩展范围，空数组表示仅保留三个绑定。不要重复列出已绑定的 Bot。预览核对候选、版本和权限，候选缺失或配置改变时修正配置并重新预览。省略该字段即可恢复默认范围，已启动的 Run 保持原快照。

FlowAgent 在原 ReAct 循环中结合议题、基准提交的技术栈线索、冻结能力及当前检查记录串行选人。执行时间线中展开分派，点击检查证据可定位到当次尝试。评估前单独记录各任务可接受的执行者，不向模型提供预期答案。系统检查与人工审批不计入 Bot 选人次数。

新运行默认最多派发 13 次，系统检查和 Bot 任务都占用派发次数。已冻结的上限继续生效。只剩两次时不再派发新修复。修改后下一步需复测，全部检查通过后优先独立评审。最后一次若已有检查快照，只允许独立评审或停止。遇到阻塞、无进展或需要人工证据时仍可提前停止。评审不会将失败的检查改判为通过。

运行 `pnpm test` 检查配置、审批和证据，运行 `pnpm test:browser` 检查演示工作台交互、预取、骨架屏和错误恢复。真实 CLI 联调请使用独立 WORKHUB_HOME，复制已审核的 checks.json 后再预览。

<a id="delivery"></a>

## 验收报告与草稿交付

在议题的「验收」页按 Run 查看基准检查、复测、复核意见和证据编号，下载独立 HTML。运行记录保存在本机。工作树变化后原始结果保留，当前结论会标明失效。报告和日志只在可信环境下查看，分享前请复核敏感信息。

自动生成模式无需配置文件。选择手动配置时，预览中需核对授权范围。在本机 WORKHUB_HOME 的 checks.json 中配置完整 Issue URL、每条验收条件对应的步骤、检查、可公开的范围和精确文件名。命令数组不经过 shell，示例中的绝对路径需要替换为实际位置。以下示例检查组件方法，使用模拟的 Vue 引用。它不覆盖排序和完整应用交互。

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

启动抽屉对真实草稿预览同时提交 `publishDraft: true` 和 `autoFix: true`。Runner 从本机受信任的交付计划读取文件清单，预览后更改配置会使授权失效。旧客户端省略 autoFix 时仍按步骤审批。授权不包含额外 MCP 操作或新命令。

启动后先运行基准检查。FlowAgent 根据当前证据选择 Bot，Runner 为每次范围内写入记录 FlowAgent、操作摘要和快照。文件网关拒绝清单外路径和链接。每次修复后先复测，剩余不足三次分派时禁止再写。十三次预算可容纳一次基准和四轮修复、复测与复核。预算耗尽、越权或证据不足时不能交付。通过后先归档验收证据，再推送和创建草稿。回读远端确认成功后生成带草稿链接的独立报告，保留交付前版本。

在启动抽屉中逐条核对验收条件，确保内容和顺序与配置一致，再预览草稿。仅对允许触发 CI 的仓库授权，提前检查流水线是否包含部署、发布包或外部通知。确认后，原 ReAct 引擎先检查基准，再按审批执行修改。独立复核和复测通过后，Runner 用临时 Git 索引创建提交，保留验收工作树，推送到预览中的任务分支并创建 GitHub Draft PR 或 GitLab Draft MR。草稿描述公开范围、条件、提交和运行 ID，不上传原始日志。

后续 Run 可明确授权续接该账号同一草稿，必须以已登记提交为父提交并校验远端现状。已被人工修改的草稿描述、目标分支变更、未知远端结果或外部提交均需要人工核对。重启不重放推送。未授权草稿交付的任务不因配置文件存在而发布。

### Visual acceptance reports

New local runs archive a standalone HTML report when they finish, fail, stop, or receive a manual assessment. Workhub groups evidence by criterion and attempt. The report follows the run revision and checkout freshness under `$WORKHUB_HOME/acceptance/v1/<revision>-<freshness>/reports/<run-id>.html`. Opening a missing report rebuilds it from persisted evidence without running commands or publishing. Manual frontend-acceptance attachments in `reports/<run-id>.html` take display precedence. Only the execution evidence controls acceptance.

A trusted check can capture a sanitized PNG and emit a single line on stdout, for example from a local Playwright check.

```js
console.log(
  "WORKHUB_SCREENSHOT=" + (await page.screenshot()).toString("base64"),
);
```

Use a dedicated check per visual scenario. Capture before asserting so failures keep their screenshot. Avoid credentials and sensitive page content. The PNG counts toward the command output limit of 2 MiB including Base64 and logs. The first PNG per check is attached. Set `requireScreenshot: true` on a planned check to fail when the screenshot is missing. Checks without images still produce text evidence. Reports stay local and have a 32 MiB limit. Archive failure blocks draft publication.

新分支使用 `<type>/issue-<编号>-<简述>`，例如 `feat/issue-16-sort-example`。类型复用 Workhub commitlint 预设 `@commitlint/config-conventional` 的 `type-enum`。本机 checks.json 可设置 `delivery.type` 和 `delivery.suffix`。自动回归修复使用 fix，其他任务优先读取配置，其次识别公开交付标题或议题标题中的 Conventional Commits 前缀，再按常见中英文关键词推断，无法判断时使用 chore。未指定后缀时从公开交付标题提取英文和数字简述，无合适内容时保留类型和编号。续交同一草稿沿用已记录分支，包括旧版 workhub 分支。已合并或关闭的草稿不会被覆盖，新任务请使用不同后缀。

交付预览冻结一条 Conventional Commits 标题，例如 `docs(table): document scroll events and sorting`。提交信息和 GitHub PR 标题共用该值。GitLab 草稿保留平台标记 `Draft: `，其后的正文与提交信息一致。预览与发布前使用 Workhub 的 commitlint.config.ts 校验，不执行目标仓库的配置。过长的标题会在预览时缩短并保留末尾 CI 跳过标记。续交先核对远端原标题，若被其他人修改则停止。创建或更新后独立回读标题。

新提交的作者和提交者均为该 Run 登录的平台用户名。GitHub.com 使用账号 ID 与用户名对应的 noreply 地址，GitLab 优先使用平台指定的提交邮箱，其次使用公开邮箱。企业 GitHub 使用公开资料邮箱。无可用地址时退回实例域名下的 noreply 地址，平台可能无法关联头像。推送前回读提交身份，身份不符时终止。此规则不会改写历史提交或更改本机 Git 配置。

For a new task on an issue whose earlier draft has merged, set an explicit `delivery.suffix` such as `sort-example` in checks.json. Verify the new branch in preview. An existing draft keeps its original branch even when the title changes. The suffix is limited to 1–32 lowercase letters, digits and hyphens, starting with a letter or digit.

### 浏览器验收与运行指标

在工作区 checks.json 中以仓库完整 HTTPS 地址为键，配置 `{"browser":{"root":"/absolute/prepared"}}`。只使用可信项目和已准备好依赖的本机目录。支持 Vue CLI 和 Vite。启动开发服务器会执行项目代码，临时目录不提供操作系统级沙箱。

议题中的未勾选清单可写成 `- [ ] 点击「提交」后显示「完成」` 或 `- [ ] Click "Submit" then see "Done"`。只有全部待办都匹配时才自动生成检查。复杂操作按完整议题地址配置 criteria 与 browser.scenarios。预览时确认步骤与验收范围。要求截图的检查在修改前先跑基准，复测另存证据。仓库规则不会从议题继承发布授权。

设置页中的耗时和转化率来自当前浏览器，API 启动不补算。证据覆盖率和无进展重复分派按当前账号的已结束运行计算，模拟数据单独查看。

### Bot 全局目录与受信 MCP

在 Bots 中选择 Runtime，展开高级设置。生成、优化和推荐会调用该 CLI 的模型服务，先检查输入中是否包含私密信息。应用只更新草稿，保存才会改变配置。Skill 仅读取 SKILL.md，不自动执行其脚本或导入其他文件。用户目录中的链接须指向同名目录。发现过程不启动 MCP。

除了内置 workhub.node_version，允许绑定的全局服务由工作区 trusted-mcp.json 指定。键为 codex-服务名或 claude-服务名。每项提供 command（与全局配置相同的绝对路径）、sha256（可信可执行文件的完整摘要）和 tools（允许的工具名数组）。当前仅支持不需要参数、自定义环境或工作目录的独立 stdio 可执行文件。不要为未经审查的程序添加信任。Runner 预览和调用均核对程序摘要，服务还须明确声明工具只读。HTTP、带参数的启动器和缺少受信清单的服务仅显示，不可绑定。

## FlowAgent 云端模型

打开 Settings → General → Agent runtime → Cloud models。选择服务商，填写完整模型 ID 和该服务商专用的 API Key。验证会发送一条固定 JSON 测试提示，可能计费，不包含 Issue。验证成功后，在上方 Agent runtime 列表中选择该模型，与 Codex 和 Claude Code 共用一组单选项。添加不会自动切换默认值。模型 ID 由用户指定，不枚举供应商账号下的模型。

中国大陆分组支持 DeepSeek、通义千问、Kimi、智谱 GLM、火山方舟（豆包）、百度千帆、硅基流动和 MiniMax。火山方舟可填写已开通的接入点 ID。国际分组支持 OpenAI、Anthropic、Gemini、Mistral、Groq、xAI 和 OpenRouter。使用兼容 Chat Completions 或 Anthropic Messages 的文本模型。只向所选服务商的预设 HTTPS 接口发送密钥，不跟随重定向。

密钥按工作台账号隔离，存放在 Workhub 数据目录的 cloud-models 子目录中。文件是明文，Unix 权限 600，勿提交到仓库或分享备份。重复添加同一服务商和模型可替换密钥。保存立即生效，其他打开的设置页每 15 秒同步。切回本机后可移除未被活动 Run 占用的模型。

启用后，新的调度请求可能把议题、代码片段、验收条件、Bot 指令和检查输出传给该服务商。请先确认数据允许外发。仅 FlowAgent 使用云端模型，Bot、Git、工具和审批权限不变。切换模型后需要重新预览，既有 Run 保留原模型。模型不可用时不自动切换服务商。其他尚未适配的 CLI 仅按文件名检测，不会自动执行。

本机 AGY（Antigravity CLI，已验证 1.6.7）需先执行 `agy login`，确认 `agy models` 可用。在 Settings → Agent runtime 选择 AGY。优先使用 `~/.local/bin/agy`，其次使用 PATH。选择和运行预检时检查模型列表。调度使用本机 CLI 的默认模型，任务上下文可能发送给其模型服务。AGY 仅在独立临时目录内返回结构化分派决策，禁止工具调用。Bot 执行环境保持独立。

## Cloud agents

Settings → General → Agent runtime → Cloud agents lists Qoder Cloud Agents and Claude Managed Agents. Both require a dedicated agent without tools, MCP, skills or subagents. Only connect a service approved to receive issue content, code fragments and check results. Configuration files are machine-wide, so use separate Workhub data directories for separate trust boundaries.

For [Claude Managed Agents](https://platform.claude.com/docs/en/managed-agents/sessions), create a private `claude-managed.json` in the Workhub data directory (Unix mode 600) with `token` (Anthropic API key), `agent` (agent ID), and `environment` (environment ID). Use Connect and enable. Workhub verifies the agent and environment, pins the version in the preview, checks session resources before sending the task and requests archival after dispatch.

### Qoder Cloud Agents (optional)

Use a dedicated Qoder agent with no tools, skills, MCP or subagents and an isolated environment. Supply `WORKHUB_QODER_TOKEN` (Qoder PAT), `WORKHUB_QODER_AGENT_ID` and `WORKHUB_QODER_ENVIRONMENT_ID` to the server process at startup through your secret manager. Keep credentials out of repository files. For hot reload, save a private `qoder.json` file (Unix mode 600) in the Workhub data directory with keys `token`, `agent` and `environment`. This file takes precedence over startup variables. Open Settings → General → Agent runtime → Cloud agents → Qoder Cloud Agents → Connect and enable. Demo mode simulates this connection.

Workhub checks the agent and environment before selecting Qoder for this workspace. The run preview pins the target and agent version. Each dispatch uses a fresh [Qoder session](https://docs.qoder.com/cloud-agents/api/sessions/create) and reads its [events](https://docs.qoder.com/cloud-agents/api/sessions/events/list). The coordinator must return a JSON decision. Workhub validates the decision locally and keeps Bot execution, Git and approval controls local.

Issues, notes, criteria, Bot instructions, execution history and check output can contain sensitive information and source code. Only enable this for data approved for Qoder. Dispatches can incur charges. Cancellation and archiving are best effort. Check Qoder for remaining sessions after network failures. Select a local CLI for future runs to stop using the cloud. Existing runs retain their pinned runtime.

### Skill discovery

Before dispatch, FlowAgent sees up to three hints per Bot, limited to its enabled optional instructions. The role, current failed checks and Issue title or description determine the ranking. The decision event records the assigned Bot's recommendations and selected IDs separately. FlowAgent may decline all hints or choose other allowed skills. Only selected optional instructions reach the Bot automatically. Explicit searches can still return reference excerpts.

With a frozen pstack binding, the local gateway exposes a read-only `read_pstack` tool. Empty arguments list the pinned paths and put three skill descriptions for the current Research, Fix or Review role first. The role comes from the frozen bot, not the caller. A recommendation neither enables a skill nor records a document read. For up to three top skill matches, the gateway includes a short procedure alongside the applicability summary. These Workhub summaries cover the 60 bundled skills. Full instructions and exceptions remain available by exact path. Successful tool traces include the paths delivered in `excerpts`. An excerpt on its own counts only as part of the lookup.

- `{"query":"regression"}` searches bundle paths and skill descriptions. It returns up to ten matches, favoring path matches. Short Chinese terms such as `调试`, `回归` and `验证` also work.
- `{"path":"skills/blast-radius/SKILL.md"}` reads one verified document. Query and path are mutually exclusive. Search and directory calls count as lookups. The preview excludes query text.

### Live Workspace previews

The local UI requests a private, read-only stream for up to four run IDs. The server verifies the session, run owner and remote issue before opening it, rechecks account continuity and renews the stream every two minutes. The shared event stream still carries invalidations only.

- Code previews sample worktree diffs after gateway activity and on completion. The caret and progressive reveal replay a saved diff of up to 6,000 characters. They do not capture individual keystrokes. Reduced motion shows the full excerpt immediately.
- Built-in Playwright checks send JPEG frames on load, before clicks and after actions over a separate pipe. Between actions, the runner samples changed frames every 150 ms when available. The pointer marks the target center measured before the click. Ordinary checkbox and radio inputs stay visible. All other inputs, text areas, editable elements and regions marked `data-private` or `data-sensitive` are masked. Other visible content may still appear. Use test data. Oversize frames may be skipped.
- Expand a monitor and open **Skills Activity**. The latest snapshot counts events across the 64 most recent groups by agent, action and skill or resource. Loaded counts instruction injections, including repeated coordinator rounds. Lookups count successful `read_pstack` requests, separating index queries from document reads.
- Used counts successful skill commands, successful skill MCP calls, and explicit report citations. A citation line such as `Applied pstack:principle-prove-it-works artifact-<UUID>` requires a skill that was loaded, appeared in returned procedure excerpts or had its exact `SKILL.md` successfully read, plus a successful read of that artifact in the same attempt. Supported prefixes are `Applied`, `Used`, `已应用` and `已使用`. A citation records attribution by the agent. A zero count means there was no qualifying evidence. No prompt changes are needed to collect activity.
- The activity strip shows the execution phase, observed tool call count and time since the last update. Pausing the preview hides live activity until playback resumes.
- Tests show check boundaries, duration and recognized progress counters. Arbitrary command output, model prompts and reasoning are excluded.
- Runner retains at most 16 preview frames per run, including up to six screenshots, for up to 12 runs. Buffers expire after two minutes of inactivity. The open tab keeps a bounded history until the monitors unmount. Previews have no effect on verdicts or approvals. Demo scenes are simulated.
