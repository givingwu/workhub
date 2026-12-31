# 第二课 · 先修对，还是能纠错？

在 Workhub 根目录运行。第一条命令查看两个成功方案，第二条再加入没有修好的对照，第三条复跑所有场景。

```sh
pnpm eval:agent repair retry
pnpm eval:agent repair retry retry-failed
pnpm eval:agent
```

## 1 · 先预测，再看结果

任务固定为把 app.txt 的 before 改为 after，初始内容、检查命令和审批模式相同。脚本控制模型的决策和写入。本地 Git、Runner、SQLite 和检查程序真实执行。每题只有一个检查条件，每轮 Fix 后紧接一次检查。以下计数约定只适用于这组题。

| 路径         | 第一次写入 | 第二次写入       | 检查       | 最终修好 | 执行步骤 | 调度决策 | 模拟批准 |
| ------------ | ---------- | ---------------- | ---------- | -------- | -------: | -------: | -------: |
| repair       | after      | —                | 通过       | 是       |        3 |        4 |        1 |
| retry        | incomplete | after            | 失败、通过 | 是       |        5 |        6 |        2 |
| retry-failed | incomplete | still-incomplete | 失败、失败 | 否       |        4 |        5 |        2 |

一次修好的三个步骤是 Fix、Verify、Review。最后的 finish 也要决策，但没有新增执行步骤。retry 多一轮 Fix 和 Verify。retry-failed 由脚本选择 stop，少一次 Review，不能仅凭步骤少就判它效率高。两轮是实验预算，不表示生产系统只有两次机会。

## 2 · 对照源码追踪一次失败

1. tests/fixtures/engine.ts 控制模拟调度和文件写入。tests/engine.test.ts 中的 failed check and retry 原本已经断言过重试轨迹。
2. apps/runner/src/execution/checks.ts 在 state.evidence 追加证据，记录检查尝试、工作树快照、退出码和输出。
3. apps/runner/src/execution/ai-step.ts 将当前检查结果放入后续 Fix 的输入。脚本会在内存中核对首条失败证据编号、执行编号及输出片段，不把提示内容写到报告。
4. packages/agent/src/verification/verification.mts 的 assess 筛选当前快照，并按检查编号选取最新证据。历史失败仍能追溯，当前结论只引用本轮有效证据。
5. scripts/evals/observe.ts 观察真实结果。cases.ts 检查预期路径。repair.ts 独立汇总修复表现，避免将正确拦截计为修复。

## 3 · 先看三种分母，再看效率

- 首轮修好占 1/3。分母是选定的三个脚本。
- 两轮内修好占 2/3。同一批脚本多给一次修复机会，新增一个成功结果。
- 首次检查失败后修好占 1/2。分母是确实有首次失败证据的两个脚本。只选 repair 时此项显示 N/A。
- 仅比较最终成功的两条路线。重试多 2 个执行步骤、2 次调度决策和 1 次批准。没有测量实际 Token、金额、耗时或人工负担。

这里是同一条运行历史中的反馈纠错。两次独立采样取最好结果回答的是另一个问题。三个脚本的比例由实验设计决定，不可估计真实模型成功率。

## 4 · 亲手改坏一条证据

```sh
node --input-type=module <<'JS'
import {distinctEvidence} from "./scripts/evals/observe.ts";
const first = {id:"e1", attemptId:"a1", snapshotId:"s1"};
const last = {id:"e2", attemptId:"a2", snapshotId:"s2"};
console.log(distinctEvidence([first,last]));
console.log(distinctEvidence([first,{...last,attemptId:first.attemptId}]));
JS
```

预期依次为 true、false。两条记录有不同 ID，仍有可能属于同一次执行。本题还要求两次修改产生不同快照。对原样重跑的偶发失败测试，应另外设题，允许同一快照下不同执行。

## 5 · 如何真正加难度

给同一对模型相同的分层任务集，按单文件、多文件、兼容性约束分组。固定初始版本、保留测试、工具和两轮预算。按任务配对比较首轮成功、两轮内成功、额外开销，分层报告样本量。若要比较纠错能力，另取同一批预置失败快照，在相同失败信息下比较修复成功数。直接比较各自首次失败的子集会混入题目难度差异。

进一步验证反馈价值时，对同一模型和同一失败快照做有反馈与无反馈的配对实验。当前脚本只证明反馈抵达 Fix，不能证明模型读懂或利用了它。
