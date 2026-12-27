import { createFileRoute, notFound } from "@tanstack/react-router";
import Detail from "../modules/issues/pages/Detail";
import { useWorkspace } from "../contexts/Workspace.context";
import {
  queries,
  issueOptions,
  currentOwner,
} from "../services/Workspace.service";

export const Route = createFileRoute("/issues/$number")({
  loaderDeps: ({ search }) => ({ repo: search.repo }),
  loader: ({ deps, params, preload }) => {
    const number = Number(params.number);
    if (
      !deps.repo ||
      !/^\d+$/.test(params.number) ||
      !Number.isSafeInteger(number) ||
      number < 1
    )
      throw notFound();
    const owner = currentOwner();
    // Let the route render its skeleton while the same query resolves.
    if (
      owner &&
      (!preload || queries.isFetching({ queryKey: ["issue", owner] }) < 2)
    )
      void queries.prefetchQuery(issueOptions(owner, deps.repo, number));
  },
  component: IssuePage,
});
function IssuePage() {
  const { detail } = useWorkspace();
  return (
    <Detail
      key={JSON.stringify([detail.owner, detail.repo, detail.number])}
      {...detail}
    />
  );
}
