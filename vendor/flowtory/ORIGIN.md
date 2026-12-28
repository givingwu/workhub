# Flowtory 来源与改动

来源为 [Flowtory 公开源码快照](https://github.com/givingwu/flowtory-snapshot) 的 `0cddb3c615df25a892c203e69fddc1bec462c082`，保留 [MIT 许可](LICENSE)。通过 git archive 读取指定提交，不依赖原仓库工作树或合并状态。原 Workhub 基线使用 `ed688f72da9ea1201d83c62a812cb9627fd80371` 的 Mastra 版本。

| 原模块 | Workhub 改动 |
|---|---|
| server/engine/orchestrator.mts、shared/bot-tools.mts | packages/agent/src/flowagent、packages/agent/src/bots。显式角色与稳定 ID 分离，冻结预算、阻止无进展循环，系统检查与 Bot 工具分开 |
| server/engine/engine.mts | apps/runner/src/execution/engine.mts。保留本地任务生命周期、审批、检查和恢复，移除静态编排、远程部署与发布，观察和分派策略移入 Core |
| server/adapters | packages/providers/src/git、packages/runtime、packages/agent/src/verification。调整模块路径及 MCP 网关定位 |
| server/domain、shared、server/storage | packages/contracts、packages/agent、packages/database。裁剪契约与预检，保留执行库格式，新增 Drizzle 产品索引 |
