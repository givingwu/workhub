import { Skeleton } from "./components/Skeleton";
import { createRoot } from "react-dom/client";
import {
  createHashHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { queries, usePreferences } from "./services/Workspace.service";
import { routeTree } from "./routeTree.gen";
import { upgradeHash } from "./contexts/Workspace.context";
import "./base.css";

function applyTheme({ dark }: { dark: boolean }) {
  document.documentElement.classList.toggle("dark", dark);
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) icon.href = dark ? "/favicon-dark.svg" : "/favicon-light.svg";
}
// The static document follows the OS until the saved preference is available.
document.querySelector('link[rel="icon"][media]')?.remove();
applyTheme(usePreferences.getState());
usePreferences.subscribe(applyTheme);
upgradeHash();
const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: "intent",
  defaultPreloadDelay: 100,
  defaultPreloadStaleTime: 0,
  parseSearch: (s) => Object.fromEntries(new URLSearchParams(s)),
  stringifySearch: (data) => {
    const text = new URLSearchParams(
      Object.entries(data)
        .filter(([, v]) => v != null)
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return text ? "?" + text : "";
  },
  defaultPendingMs: 150,
  defaultPendingMinMs: 0,
  defaultPendingComponent: Loading,
  defaultErrorComponent: ErrorPage,
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
function Loading() {
  return <Skeleton />;
}
function ErrorPage() {
  const en = useTranslation().i18n.language === "en";
  return (
    <main role="alert" className="panel m-6">
      <h1>{en ? "Could not load this page" : "页面加载失败"}</h1>
      <button className="primary" onClick={() => location.reload()}>
        {en ? "Retry" : "重试"}
      </button>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queries}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
