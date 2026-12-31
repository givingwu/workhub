import { createContext, useContext, type ComponentProps } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { routeSearch } from "@workhub/contracts/browser";
import type Board from "../modules/issues/pages/Board";
import type Preferences from "../modules/preferences/pages/Preferences";
import type Detail from "../modules/issues/pages/Detail";

export type Search = ReturnType<typeof routeSearch.parse>;
export type Go = (data: Search, replace?: boolean) => void;
export type Workspace = {
  board: ComponentProps<typeof Board>;
  detail: ComponentProps<typeof Detail>;
  preferences: Omit<ComponentProps<typeof Preferences>, "bots">;
};
export const WorkspaceContext = createContext<Workspace | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw Error("Workspace unavailable");
  return value;
}
const screens = {
  board: "/",
  factory: "/factory",
  live: "/live",
  attention: "/attention",
  bots: "/bots",
  settings: "/settings",
} as const;
export function viewPath(view: string) {
  return Object.hasOwn(screens, view)
    ? screens[view as keyof typeof screens]
    : "/";
}
export function queryFor(path: string, search: Search, issue?: string) {
  const q = new URLSearchParams(search);
  if (issue) {
    q.set("issue", issue);
    if (!["attention", "live", "factory"].includes(q.get("view") || ""))
      q.delete("view");
  } else {
    q.delete("issue");
    q.set(
      "view",
      Object.entries(screens).find(
        ([, value]) => value === (path.replace(/\/$/, "") || "/"),
      )?.[0] ?? "board",
    );
  }
  return q;
}
export function destination(q: URLSearchParams) {
  const { view, issue, ...search } = routeSearch.parse(Object.fromEntries(q));
  if (issue) {
    const detailSearch: Search =
      view && ["attention", "live", "factory"].includes(view)
        ? { ...search, view }
        : search;
    return {
      to: "/issues/$number" as const,
      params: { number: issue },
      search: detailSearch,
    };
  }
  return { to: viewPath(view || ""), search };
}
export function upgradeHash() {
  const hash = location.hash.slice(1);
  if (!hash || (hash.startsWith("/") && !hash.startsWith("/?"))) return;
  const params = new URLSearchParams(hash.replace(/^\/\?/, ""));
  if (hash.startsWith("/?") && !params.has("issue") && !params.has("view"))
    return;
  const values = routeSearch.safeParse(Object.fromEntries(params)).data ?? {};
  const dest = destination(new URLSearchParams(values));
  const path = dest.params ? "/issues/" + dest.params.number : dest.to;
  const query = new URLSearchParams(dest.search);
  history.replaceState(
    history.state,
    "",
    "#" + path + (query.size ? "?" + query : ""),
  );
}
export function Missing() {
  const en = useTranslation().i18n.language === "en";
  return (
    <section className="panel">
      <h1>{en ? "Page not found" : "页面不存在"}</h1>
      <Link className="btn" to="/">
        {en ? "Back to issues" : "返回议题"}
      </Link>
    </section>
  );
}
