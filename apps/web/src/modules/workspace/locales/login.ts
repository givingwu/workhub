import type { T } from "@/models/Workspace.model";
export function loginMessages(t: T) {
  return {
    demo: t("演示模式", "Demo"),
    choose: t("选择工作区", "Choose a workspace"),
    open: t("打开工作区", "Open workspace"),
    local: t("本机已登录", "Signed in locally"),
    options: t("其他方式", "More options"),
    help: t("登录帮助", "Sign-in help"),
    demoHint: t(
      "仅使用模拟账号、仓库和运行。",
      "Accounts, repositories and runs are simulated.",
    ),
    cliHint: t(
      "Workhub 使用本机 CLI 登录状态。可在终端执行以下命令。",
      "Workhub uses your local CLI session. Run these commands in a terminal.",
    ),
    disconnect: t("解除旧绑定", "Disconnect previous account"),
  };
}
