# Workhub

[English](README.md) · 简体中文

**Workhub 是一个以 Issue 为中心，由 FlowAgent 自主调度 Bots 的 AI 研发工作台。**

用户只需要关心三件事。

- **我要解决什么问题？** Issue
- **现在解决得怎么样了？** Run
- **凭什么相信已经解决了？** Evidence

## 五条核心原则

1. **产品定位**　从已有 Issue 开始。同一条 Issue 可以有多次 Run，每次都保留独立的执行记录和验收结果。
2. **用户心智**　打开 Issue 看目标，跟进 Run 看进度和阻塞，查看 Evidence 逐项核对结果。
3. **自主决策**　FlowAgent 在授权范围内按需选择 Bots 和 Skills，根据最新证据调整 Workflow。每次选择都应能追溯到当时的依据。
4. **自主验收**　Checks 负责验证，Evidence 负责证明。系统应自动生成并执行检查、收集证据，明确标出失败和未验证项。
5. **保持简单**　默认无需编排工作流或配置检查。只有需要用户决策时才打断，并说明原因和下一步。

[产品原则与全局定义](docs/PRD-v0.4.md#中心思想) · [贡献与发布](CONTRIBUTING.md)

打开「验收 → 执行证据」，逐项对比修改前和当前快照的结果。展开「技能记录」，查看 FlowAgent 每次选择[技能](docs/pstack.md)的理由、实际加载的指令和 Bot 引用的产物。

![演示工作区中的议题看板](docs/images/board.png)

## 先用演示数据试一次

准备好 Git、Node.js 24 和 pnpm 12.4.2。演示无需平台账号或模型密钥。

```sh
git clone https://github.com/givingwu/workhub.git
cd workhub
pnpm install --frozen-lockfile
pnpm build
pnpm demo
```

连接 GitHub 或 GitLab 后，进入[工厂总览](http://127.0.0.1:4318/#/factory)。选择项目或打开「实时工作台」查看任务流转。底部最多展示四个运行窗口，显示代码变更、内置浏览器检查的操作画面和测试进度。光标逐步回放已保存的代码差异，浏览器指针标记点击前的目标位置。运行中可查看当前阶段、已观测的工具调用次数和距上次更新的时间。点击放大后可切换类别、暂停预览和逐帧回看，按 Esc 返回。暂停预览不影响任务执行。「需要你」集中展示待审批和待查看的结果，点击进入对应运行逐项处理。演示环境使用模拟数据。

放大运行窗口，打开 **Skills Activity**，点击计数可筛选自动加载、主动检索和有证据的实际使用。普通复选框和单选按钮在预览中可见。敏感控件或所在区域请标记 `data-private` 或 `data-sensitive`。

打开[演示工作台](http://127.0.0.1:4318)，选择 GitHub，找到 payments-web #248「刷新后保留所选币种」。桌面和手机端都可以点击「启动运行」直接进入 Factory Map。等到写入请求出现，选择「批准一次」，再到「变更」里查看补丁。运行和报告使用模拟数据，重启后重置。

在连接页选择「打开本地文件夹」，通过 Runner 所在机器的系统对话框选择目录（Linux 需要 Zenity）。Workhub 在本机保存目录路径，只读扫描当前目录和子目录的独立 Git 仓库，跳过隐藏目录、符号链接、node_modules、链接工作树和子模块。演示模式使用示例目录。远端议题和运行需要连接对应平台。

在登录页直接选择最近使用的工作区，或点击侧栏底部账号切换账号和目录。旁边的齿轮打开设置，可在「运行记录」查看指标和历史。Workhub 复核本机 CLI 身份，不保存登录凭据。同一主机有多个账号时，先在 CLI 选中目标账号。设置支持跟随系统主题，FlowAgent 主调度可按账号选择 Codex 或 Claude Code。其他识别到的 CLI 仅展示安装状态。

要连接自己的仓库，先阅读[安全说明](SECURITY.md)。在已构建的目录运行 `pnpm start`，打开[本地工作台](http://127.0.0.1:4317)。选择 GitHub 或 GitLab 后，通过本机 gh 或 glab 检查当前身份。GitHub Enterprise Server 可在连接页输入 HTTPS 实例域名，先用 `gh auth login --hostname <主机名>` 登录。连接页优先显示本机 glab 已登录的实例。可选择 GitLab.com，或在 Self-managed GitLab 输入 HTTPS 地址或主机名。无需调整环境变量或重启服务。启动要求 Git 已可通过 HTTPS 读取仓库，且主调度和所选 Bot 使用的 CLI 已登录。在 Bots 中编辑各角色的名称和指令，保存后会在下一次运行中生效。

## 当前边界

- A 模式为单机单用户，服务只监听 127.0.0.1。仅在可信本机使用，不对公网或共享网络开放。一个数据目录只启动一个实例。
- 真实模式默认在 `~/.workhub` 保存 SQLite、议题快照、运行记录与每次独立的 Git 副本。可通过 WORKHUB_HOME 指定其他目录。解绑不会删除历史和副本。不要把数据目录加入版本库。
- 新 Run 自动归档验收报告。按[截图采集说明](docs/runner.md#visual-acceptance-reports)配置可信检查后，验收页会展示改前和复测图。将 frontend-acceptance 生成的独立 HTML 放入数据目录下的 `reports/<Run ID>.html`（最大 32 MiB），刷新对应议题的「验收」页即可查看截图、筛选场景和复测记录。原有「执行证据」仍可下载。附件仅供本机查看，不参与验收判定或草稿发布。
- [FlowAgent](packages/agent/src/flowagent/orchestrator.mts) 直接分派 Bot。新 Run 不需要预设步骤。相关模块抽取自 [Flowtory 自主调度版](vendor/flowtory/ORIGIN.md)。旧版未结束的 Run 在升级后中断，待批授权失效。升级前请先处理旧任务并备份数据目录。
- 对支持的 JavaScript、TypeScript、React 和 Vue 项目，点击「启动运行」即可。FlowAgent 会将议题和源码快照交给已配置的模型，选择最多 6 个已有源文件，生成验收条件和隔离回归测试。组件验收首次使用前运行 `pnpm exec playwright install chromium`。Workhub 在离线 Chromium 中挂载组件、点击控件并保存前后截图。FlowAgent 按任务类型选择验证方式。新功能验证新增能力和旧用法，缺陷修复先复现问题，界面任务可测量尺寸和滚动位置。提取函数的重构需保留既有行为并验证新函数确实被调用，性能优化可比较同一输出所需的操作次数。每次改动后重新检查并独立复核。其他项目可[配置可信检查和交付范围](docs/runner.md#delivery)，本机命令可能执行仓库代码。
- 自动启动时若响应丢失，在原标签页刷新即可核对结果。浏览器只查询本次请求，找到后打开原 Run。若未创建 Run，需重新授权才能启动。
- 同一议题最多一个活动 Run。验收通过后自动推送任务分支，创建或更新带公开验收清单的草稿，可能触发 CI。不会自动合并或关单。验收页可下载独立 HTML 报告。
- 真实运行保存到 ~/.workhub/flowtory。执行步骤、审批和当前验收结果可从议题的 Workflow Runs 查看。当前支持自定义三个内置角色，暂不开放多 Runtime 和 MCP 编辑。
- [Runner 边界](docs/runner.md)描述未来 C 的接入位置。

## 变更与审批

在议题的「变更」页选择 Run，默认按 Unified 显示。使用文件树筛选或跳转，切换 Split 对照两侧代码，下载 Diff 保留原始内容。审阅状态按浏览器、Run 与差异内容保存。勾选「已审阅」只影响浏览器显示。

审批页复用同一套 @pierre/diffs 组件。补丁审批展示待应用内容。Flowtory 执行前审批展示操作说明与当前已应用的工作树差异，下一步的补丁要等执行后才能查看。

## 继续阅读

- [产品需求](docs/PRD-v0.4.md) · [Runner](docs/runner.md) · [参与开发](CONTRIBUTING.md)
- [Flowtory 源码快照](https://github.com/givingwu/flowtory-snapshot) · [模块来源与改动](vendor/flowtory/ORIGIN.md)
- [vue-mfe 示例仓库](https://github.com/givingwu/vue-mfe) · [议题回归脚本](examples/vue-mfe-8/check.cjs)
- [MIT 许可证](LICENSE)
