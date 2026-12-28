import type { T } from "@/models/Workspace.model";
export function issueCardMessages(t: T) {
  return {
    expand: t("展开全部标签", "Show all labels"),
    collapse: t("收起标签", "Show fewer labels"),
    comments: t("评论", "Comments"),
    unassigned: t("未指派", "Unassigned"),
    review: t("处理审批", "Review"),
    evidence: t("查看证据", "Evidence"),
    inspect: t("查看原因", "Inspect"),
    viewRun: t("查看运行", "View run"),
    rerun: t("再次运行", "Run again"),
    start: t("启动运行", "Start run"),
    results: t("查看结果", "Results"),
    viewIssue: t("查看议题", "View issue"),
  };
}
