import { create } from "zustand";
import { rpc, type Payload, type Result } from "./WorkhubApi.service";
import { QueryCache, QueryClient, queryOptions } from "@tanstack/react-query";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { runEvent } from "@workhub/contracts/browser";

type SessionState =
  | { session: Result<"session">; error?: never }
  | { session?: never; error: string };
export const sessionOptions = queryOptions({
  queryKey: ["session"] as const,
  queryFn: async ({ signal }): Promise<SessionState> => ({
    session: await rpc.session({}, signal),
  }),
  staleTime: Infinity,
});

// Ignore late authentication errors from a previous account.
function handleAuthError(error: unknown, owner: unknown) {
  if (
    owner &&
    owner === currentOwner() &&
    error instanceof Error &&
    ["AUTH", "GITLAB_AUTH"].includes(error.message)
  ) {
    queries.setQueryData(sessionOptions.queryKey, { error: error.message });
  }
}

export const queries = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => handleAuthError(error, query.queryKey[1]),
  }),
  defaultOptions: {
    queries: {
      networkMode: "always",
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});
export type Theme = "light" | "dark" | "system";
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const initialTheme: Theme =
  localStorage.theme === "light" || localStorage.theme === "dark"
    ? localStorage.theme
    : "system";
const isDark = (theme: Theme) =>
  theme === "system" ? systemDark.matches : theme === "dark";
export const usePreferences = create<{
  theme: Theme;
  dark: boolean;
  setTheme: (theme: Theme) => void;
}>((set) => ({
  theme: initialTheme,
  dark: isDark(initialTheme),
  setTheme: (theme) => {
    localStorage.theme = theme;
    set({ theme, dark: isDark(theme) });
  },
}));
systemDark.addEventListener("change", () => {
  if (usePreferences.getState().theme === "system")
    usePreferences.setState({ dark: systemDark.matches });
});
void i18n.use(initReactI18next).init({
  lng: localStorage.lang === "en" ? "en" : "zh",
  fallbackLng: "zh",
  interpolation: { escapeValue: false },
  resources: {
    zh: {
      translation: { theme: "切换主题", language: "简体中文", retry: "重试" },
    },
    en: {
      translation: { theme: "Theme", language: "English", retry: "Retry" },
    },
  },
});
export function watchRuns(setDisconnected: (value: boolean) => void) {
  const stream = new EventSource("/api/events");
  let timer: number | undefined;
  function invalidate() {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      void queries.invalidateQueries({ queryKey: ["states"] });
      void queries.invalidateQueries({ queryKey: ["issue"] });
      window.dispatchEvent(new Event("workhub:run"));
    }, 250);
  }
  stream.onmessage = (event) => {
    try {
      if (runEvent.safeParse(JSON.parse(event.data)).success) invalidate();
    } catch {
      /* Ignore malformed stream frames. */
    }
  };
  // Reconcile missed events after reconnect. Initial reads already run on mount.
  let reconnecting = false;
  stream.onerror = () => {
    reconnecting = true;
    setDisconnected(true);
  };
  stream.onopen = () => {
    setDisconnected(false);
    if (reconnecting) invalidate();
    reconnecting = true;
  };
  return () => {
    stream.close();
    clearTimeout(timer);
  };
}

export function issueOptions(owner: string, repo: string, number: number) {
  return queryOptions({
    queryKey: ["issue", owner, { repo, number }] as const,
    queryFn: ({ signal }) => rpc.issue({ owner, repo, number }, signal),
    staleTime: 5000,
    gcTime: 60000,
  });
}

export function capabilityOptions(owner: string) {
  return queryOptions({
    queryKey: ["capabilities", owner] as const,
    queryFn: ({ signal }) => rpc.capabilities({ owner }, signal),
    gcTime: 0,
  });
}

// Commands are explicit, never replayed, and discard variables after completion.
function command<I, O>(mutationFn: (input: I) => Promise<O>, input: I) {
  return queries
    .getMutationCache()
    .build(queries, {
      mutationFn,
      retry: false,
      gcTime: 0,
      networkMode: "always",
    })
    .execute(input);
}
export const sessionApi = {
  folder: () => command(() => rpc.folder({}), {}),
  switchAccount: (input: Payload<"switchAccount">) =>
    command((data) => rpc.switchAccount(data), input),
  connect: (input: Payload<"connect">) =>
    command((data) => rpc.connect(data), input),
  disconnect: () => command(() => rpc.disconnect({}), {}),
};
type Scoped<
  K extends
    | "projects"
    | "list"
    | "issue"
    | "startStatus"
    | "autostart"
    | "preview"
    | "start"
    | "resolve"
    | "approve"
    | "reject"
    | "stop"
    | "seen"
    | "accept",
> = Omit<Payload<K>, "owner">;
type WithoutOwner<T> = T extends { owner: string } ? Omit<T, "owner"> : never;

export function listOptions(owner: string, data: Scoped<"list">) {
  return queryOptions({
    queryKey: ["list", owner, data],
    queryFn: ({ signal }) => rpc.list({ ...data, owner }, signal),
    staleTime: 5000,
    gcTime: 60000,
  });
}
export function workspaceApi(owner: string | undefined) {
  async function scoped<T>(fn: (owner: string) => Promise<T>) {
    try {
      if (!owner) throw Error("AUTH");
      return await fn(owner);
    } catch (e) {
      handleAuthError(e, owner);
      throw e;
    }
  }
  return {
    projects: (data: Scoped<"projects">, signal: AbortSignal) =>
      scoped((owner) => rpc.projects({ ...data, owner }, signal)),
    list: (data: Scoped<"list">) =>
      scoped((owner) => queries.fetchQuery(listOptions(owner, data))),
    issue: ({ repo, number }: Scoped<"issue">, fresh = false) =>
      scoped((owner) =>
        queries.fetchQuery({
          ...issueOptions(owner, repo, number),
          ...(fresh ? { staleTime: 0 } : {}),
        }),
      ),
    states: (signal: AbortSignal) =>
      scoped((owner) => rpc.states({ owner }, signal)),
    flowRuntime: (kind: Payload<"flowRuntime">["kind"]) =>
      scoped((owner) => command(() => rpc.flowRuntime({ owner, kind }), {})),
    capabilities: () =>
      scoped((owner) => queries.fetchQuery(capabilityOptions(owner))),
    resolve: (data: Scoped<"resolve">) =>
      scoped((owner) =>
        queries.fetchQuery({
          queryKey: ["resolve", owner, data],
          queryFn: ({ signal }) => rpc.resolve({ ...data, owner }, signal),
          gcTime: 0,
        }),
      ),
    extensions: (
      runtime: Payload<"extensions">["runtime"],
      signal: AbortSignal,
    ) => scoped((owner) => rpc.extensions({ owner, runtime }, signal)),
    assist: (data: WithoutOwner<Payload<"assist">>, signal: AbortSignal) =>
      scoped((owner) => rpc.assist({ ...data, owner }, signal)),
    bots: (data: WithoutOwner<Payload<"bots">>) =>
      scoped((owner) =>
        command((input) => rpc.bots({ ...input, owner }), data),
      ),
    startStatus: (data: Scoped<"startStatus">, signal: AbortSignal) =>
      scoped((owner) => rpc.startStatus({ ...data, owner }, signal)),
    autostart: (data: Scoped<"autostart">) =>
      scoped((owner) =>
        command((input) => rpc.autostart({ ...input, owner }), data),
      ),
    preview: (data: Scoped<"preview">) =>
      scoped((owner) =>
        command((input) => rpc.preview({ ...input, owner }), data),
      ),
    start: (data: Scoped<"start">) =>
      scoped((owner) =>
        command((input) => rpc.start({ ...input, owner }), data),
      ),
    approve: (data: Scoped<"approve">) =>
      scoped((owner) =>
        command((input) => rpc.approve({ ...input, owner }), data),
      ),
    reject: (data: Scoped<"reject">) =>
      scoped((owner) =>
        command((input) => rpc.reject({ ...input, owner }), data),
      ),
    stop: (data: Scoped<"stop">) =>
      scoped((owner) =>
        command((input) => rpc.stop({ ...input, owner }), data),
      ),
    seen: (data: Scoped<"seen">) =>
      scoped((owner) =>
        command((input) => rpc.seen({ ...input, owner }), data),
      ),
    accept: (data: Scoped<"accept">) =>
      scoped((owner) =>
        command((input) => rpc.accept({ ...input, owner }), data),
      ),
  };
}
export type Api = ReturnType<typeof workspaceApi>;
export function currentOwner() {
  const session = queries.getQueryData(sessionOptions.queryKey)?.session;
  return session && "owner" in session ? session.owner : undefined;
}
