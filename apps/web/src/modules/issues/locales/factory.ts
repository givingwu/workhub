import type { State, T } from "@/models/Workspace.model";
export function decision(s: State, t: T) {
  switch (s.status) {
    case "approval":
      return t(
        "核对执行范围和改动。批准一次后，Runner 才能继续这一步。",
        "Check the scope and changes. Approve once to let the runner proceed.",
      );
    case "review":
      return t(
        "对照验收条件检查最新证据，确认还有哪些场景需要复测。",
        "Compare the latest evidence with the criteria and check for gaps.",
      );
    case "interrupted":
      return t(
        "运行已中断。检查最后一步和未完成的变更，再决定是否重新运行。",
        "Inspect the last step and unfinished changes before restarting.",
      );
    case "rejected":
      return t(
        "请求已拒绝。核对原因和范围后再决定是否重试。",
        "Check the declined request and scope before retrying.",
      );
    default:
      return t(
        "检查失败步骤和错误信息，确认是否需要调整执行方案。",
        "Inspect the failure and decide whether to revise the plan.",
      );
  }
}
export function roles(t: T) {
  return [
    ["FlowAgent", t("协调任务与分派", "Orchestration")],
    ["Research", t("调查代码路径", "Code investigation")],
    ["Fix", t("实现与修复", "Implementation")],
    ["Review", t("独立复核", "Independent review")],
    ["Runner", t("执行验证", "Verification")],
  ];
}
export function role(s: Pick<State, "step">) {
  switch (s.step) {
    case "research":
      return 1;
    case "fix":
      return 2;
    case "review":
      return 3;
    case "verify":
    case "check":
      return 4;
    default:
      return 0;
  }
}
