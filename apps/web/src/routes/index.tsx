import { createFileRoute } from "@tanstack/react-router";
import Board from "../modules/issues/pages/Board";
import { useWorkspace } from "../contexts/Workspace.context";
import {
  currentOwner,
  listOptions,
  queries,
} from "../services/Workspace.service";
export const Route = createFileRoute("/")({
  loaderDeps: ({ search }) => ({
    repo: search.repo,
    mine: search.all === undefined,
  }),
  loader: ({ deps, preload }) => {
    const owner = currentOwner();
    if (
      owner &&
      deps.repo &&
      (!preload || queries.isFetching({ queryKey: ["list", owner] }) < 2)
    )
      void queries.prefetchQuery(
        listOptions(owner, { repo: deps.repo, page: 1, mine: deps.mine }),
      );
  },
  component: Issues,
});
function Issues() {
  const { board } = useWorkspace();
  return <Board {...board} />;
}
