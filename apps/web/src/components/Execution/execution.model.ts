import type { Preview } from "@/models/Workspace.model";
import { type Run, type T } from "@/models/Workspace.model";
export type Candidate = NonNullable<Preview["plan"]>["candidates"][number];
export type Attempt = NonNullable<Run["trace"]>["attempts"][number];
export const time = (v: string) => new Date(v).toLocaleString();
export function label(step: string, t: T) {
  return (
    {
      research: t("分析", "Research"),
      fix: t("修复", "Fix"),
      review: t("独立复核", "Review"),
      verify: t("执行检查", "Run checks"),
      summary: t("汇总结果", "Summarize"),
      finish: t("结束运行", "Finish"),
      stop: t("停止分派", "Stop"),
      complete: t("结束运行", "Complete"),
      otherwise: t("转人工", "Escalate"),
    }[step] || step
  );
}
export function state(value: string, t: T) {
  return (
    {
      pending: t("等待审批", "Awaiting approval"),
      approved: t("已批准", "Approved"),
      rejected: t("已拒绝", "Rejected"),
      invalidated: t("已失效", "Expired"),
      allowed: t("允许", "Allowed"),
      blocked: t("被策略阻止", "Blocked"),
      succeeded: t("已执行", "Executed"),
      running: t("执行中", "Running"),
      failed: t("失败", "Failed"),
      interrupted: t("中断", "Interrupted"),
      cancelled: t("已取消", "Cancelled"),
      waiting: t("等待", "Waiting"),
    }[value] || value
  );
}
