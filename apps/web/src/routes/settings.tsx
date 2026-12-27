import { createFileRoute } from "@tanstack/react-router";
import Preferences from "../modules/preferences/pages/Preferences";
import { useWorkspace } from "../contexts/Workspace.context";
export const Route = createFileRoute("/settings")({ component: Page });
function Page() {
  const { preferences } = useWorkspace();
  return <Preferences {...preferences} bots={false} />;
}
