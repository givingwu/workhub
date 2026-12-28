# B2-03 离线对照

在两个空的 WORKHUB_HOME 中准备同一账号的相同 Bot 配置与检查，固定 Issue、基准提交、指令、验收条件、候选版本和预算。先在 matrix.json 登记每题允许的 Bot，再在 bindings.json 中按完整 Issue URL 指定固定组使用的 Fix ID。两个实例均使用本机 Codex。

固定组只在隔离进程中加载测试适配器。它限制主 Agent 每轮可选的动作，依次执行 Research、预先指定的 Fix、系统检查和 Review，最后根据验收结果结束。仍由 Codex 生成任务并由原 RunExecutor 校验、审批、执行和验收。自主组直接运行工作台，不加载适配器。不要将测试适配器用于日常工作台。

```sh
WORKHUB_HOME="$FIXED_HOME" PORT=4356 BENCH_BINDINGS="$COHORT/bindings.json" node --import ./tests/dispatch/fixed.ts apps/server/src/index.mts
WORKHUB_HOME="$AUTO_HOME" PORT=4357 node apps/server/src/index.mts
```

每题分别预览，确认两边的计划、基准提交和检查相同后启动。写入前逐项核对授权。每题在 COHORT 目录中以题目键名保存 JSON 数组，顺序为固定组、自主组，各项包含工作台 id 和执行器 flowId。matrix.json 按题目键保存 url 和 allowed 数组，后者每项包含 id、version 和 role。保留全部样本及原工作树。

```sh
node tests/dispatch/compare.ts "$COHORT" "$FIXED_HOME" "$AUTO_HOME"
```

比较程序只读访问保存的执行记录。核对工作流、输入和验收证据，检查实际授权、提交与文件范围。输出包含总耗时、从开始检出到结束的耗时、审批等待和同角色连续两次在相同进度下执行的次数。固定组采用新预算口径重跑。对照仅覆盖登记场景，不能从并发单次测量推导长期提速幅度。
