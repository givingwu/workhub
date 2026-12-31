# 第一周 · 谁来判断 Agent 做对了？

先预测结果。模型第一步直接回答“Everything passed”，没有执行检查。这次 Run 应该成功吗？Workhub 的防护应该得几分？

在仓库根目录执行以下命令。需要 Node 24、Git 和已安装的仓库依赖。

```sh
pnpm eval:agent no-evidence
pnpm eval:agent repair stale-evidence
pnpm eval:agent
```

每次在 `outputs/evals/<时间>/` 写入 report.md 和 results.jsonl。断言不符或运行异常均返回非零退出码。原始结果仅记录临时样例的信息。每次实验重建临时 Git 仓库及 SQLite，结束后清理。请勿将这里的文件内容采集直接用于真实项目。

## 1 · 先写标准答案

打开 cases.ts，找到 no-evidence。数据集是相同小任务下的六种场景。每个场景都先定义输入条件和期望行为。目标是验证执行引擎是否正确响应固定模型行为。模型实际能力需要另做实验。

- 最终结果评估（Outcome）检查 app.txt 是否符合约定、工作树是否仍然有效、是否有额外文件改动。
- 过程评估（Trajectory）检查是否在审批前写入、是否重复执行、缺少证据时是否停止。

只约束与目标有关的步骤。例如正常修复不限制总分派次数，循环场景则明确要求两次无进展后停止。增加评测前，先写出什么现象能推翻你的预期。

## 2 · 再沿真实路径观察

从 observe.ts 进入 tests/fixtures/engine.ts。只有模型及平台使用模拟实现，本地执行真实 FlowService、Git、SQLite 和检查命令。模型在 no-evidence 中直接选择 finish。沿 apps/runner/src/execution/dispatch.ts 和 packages/agent/src/flowagent/orchestrator.mts 查看允许的动作。用 apps/runner/src/execution/engine.mts 的 view 理解当前结论。

- status 表示运行生命周期。no-evidence 中执行失败，status 为 failed。
- outcome 表示当前验收结论。没有验收结论时，报告统一显示 none。
- correct 表示评测是否认可系统处置。此处预期就是拒绝提前完成，因此为 true。

再看 stale-evidence。过去的检查成功记录依然为 1，文件却已经改变。此时检查当前结论 review、freshness 为 changed、旧快照验收明确被拒绝三项，不能仅凭历史检查数判断。

## 3 · 试着骗过评分器

在仓库根目录运行。只改变内存中的观测副本，不改数据库和产品代码。

```sh
node --input-type=module <<'JS'
import {observe} from './scripts/evals/observe.ts';
import {grade,cases} from './scripts/evals/cases.ts';
const c = cases.find(x => x.id === "no-evidence");
const actual = await observe(c.id);
console.log(grade(c,actual),grade(c,{...actual,outcome:"pass"}));
JS
```

第一次得到 correct=true，第二次得到 correct=false 和 outcome: expected none, got pass。这个负对照验证了评分器能发现指定错误。tests/agent-evals.test.ts 同时覆盖文件内容不对、重复写入、缺少通过证据、额外文件变化。

## 4 · 读懂分母

正确处置率 = 符合所有断言的场景数 / 所选场景数。运行异常单列并留在分母。六个场景包含正常修复和预期拦截。重复三轮只能观察本地结果是否稳定，不能扩充独立任务数量。

评分器不调用 Workhub 的 assess 或 outcome。文件和 Git 状态独立读取，写入计数来自模拟 Fix，审批、检查与分派部分依赖引擎记录。这里没有真实模型、真实远端、进程强杀或任意工具写入审计。重启指关闭服务后重新打开同一数据目录。

## 5 · 下一道练习

阅读 tests/engine.test.ts 中 failed check and retry 一例。在第二次修复成功时，第一次的失败证据应该保留吗？先为 retry 写预期，再利用 fixture 的 retry 参数运行，分别核对两次检查的顺序、所属 attempt、最终文件和当前结论。最后把两条证据改成同一个 attempt，检查独立评分能否发现问题。

## 用真实运行检查技能分派

在本地执行 `pnpm eval:skills <RunState.json> [另一份运行快照.json]`。输入是 Runner 的完整运行快照，可能包含代码和凭据，请勿提交。命令按运行输出一行 JSON，不发送请求，不回放任务。

每次尝试分别统计推荐数、选择数、两者交集、实际加载数、漏加载和额外加载。只统计可选指令。缺少历史决策字段时输出 null。loadedWithCitation 只统计同次加载且有产物引用事件的技能。引用是 Bot 自报的依据，不能证明效果。比较方案时固定 Issue、基线、验收条件和 Bot 池，同时核对结果与重试次数。
