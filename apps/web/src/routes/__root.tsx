import { createRootRoute } from "@tanstack/react-router";
import { routeSearch } from "@workhub/contracts/browser.mts";
import Shell from "../modules/workspace/components/Shell";
import { Missing } from "../contexts/Workspace.context";
export const Route = createRootRoute({
  component: Shell,
  notFoundComponent: Missing,
  validateSearch: (input) => routeSearch.safeParse(input).data ?? {},
});
