import { createFileRoute } from "@tanstack/react-router";
import Board from "../modules/issues/pages/Board";
import { useWorkspace } from "../contexts/Workspace.context";
export const Route = createFileRoute("/attention")({ component: Attention });
function Attention() {
  const { board } = useWorkspace();
  return <Board {...board} queue />;
}
