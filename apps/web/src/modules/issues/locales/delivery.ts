import type { T } from "@/models/Workspace.model";

export function deliveryMessages(t: T, isUpdate: boolean) {
  const label: Record<string, string> = {
    local: t("仅本地", "Local only"),
    waiting: t("尚未交付", "Not delivered"),
    checking: t("核对验收与权限", "Checking evidence and access"),
    pushing: t("推送任务分支", "Pushing branch"),
    creating: t("创建草稿", "Creating draft"),
    draft: isUpdate
      ? t("已更新草稿", "Draft updated")
      : t("已创建草稿", "Draft created"),
    blocked: t("交付受阻", "Delivery blocked"),
    unknown: t("请核对远端结果", "Check remote state"),
  };
  const reasons: Record<string, string> = {
    REPORT: t(
      "验收报告归档失败，未推送。请检查本地存储和报告大小。",
      "Report archive failed. Check storage and report size. Nothing was pushed.",
    ),
    EVIDENCE: t(
      "缺少基准检查、有效复测或独立复核。请查看验收报告。",
      "Check baseline, retest and independent review evidence.",
    ),
    APPROVAL: t("没有获批的写入，未推送。", "No approved changes to push."),
    FILES: t(
      "文件为空、超出授权范围或包含敏感内容。请核对变更。",
      "Review empty, out-of-scope or sensitive changes.",
    ),
    RESTART: t(
      "服务已重启。请先核对远端分支与草稿，系统不会自动重试。",
      "The service restarted. Check the remote branch and draft. No automatic retry will run.",
    ),
    REMOTE: t(
      "请核对远端分支及草稿，避免重复创建。",
      "Verify the remote branch and draft before retrying.",
    ),
    PREFLIGHT: t(
      "请核对本机 Git、仓库权限及目标分支。",
      "Check Git, permissions and target branch.",
    ),
  };
  return { labels: label, reasons };
}
