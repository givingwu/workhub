import { type Go } from "@/contexts/Workspace.context";
import { type Account } from "@/models/Workspace.model";
import {
  queries,
  sessionApi,
  sessionOptions,
  workspaceApi,
} from "@/services/Workspace.service";
import { useRef, useState } from "react";
export function useWorkspaceActions({
  api,
  owner,
  repo,
  search,
  setSearch,
  setError,
  setShow,
  refreshSession,
  home,
  go,
  refreshWorkspace,
}: {
  api: ReturnType<typeof workspaceApi>;
  owner?: string;
  repo: string;
  search: string;
  setError: (message: string) => void;
  setSearch: (value: string) => void;
  setShow: (value: boolean) => void;
  refreshSession: () => Promise<unknown>;
  home: () => void;
  go: Go;
  refreshWorkspace: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [resolving, resolveBusy] = useState(false),
    [retryAction, retryAs] = useState<
      "resolve" | "connect" | "switch" | "reload"
    >("reload");
  const retryTarget = useRef<{
    key?: string;
    provider?: Account["provider"];
    host?: string;
  }>({});
  const fail = (error: Error) => setError(error.message);
  async function connect(provider?: Account["provider"], host?: string) {
    if (busy) return;
    retryTarget.current = { provider, host };
    retryAs("connect");
    setBusy(true);
    setError("");
    try {
      if (provider === "Local") {
        if (!(await sessionApi.folder()).opened) return;
        home();
      } else if (provider) await sessionApi.connect({ provider, host });
      await refreshSession();
    } catch (e) {
      fail(e as Error);
    } finally {
      setBusy(false);
    }
  }
  async function resolve() {
    if (resolving) return;
    retryAs("resolve");
    resolveBusy(true);
    setError("");
    try {
      const target = await api.resolve({ url: search });
      go({
        from: repo || "*",
        repo: target.repo,
        issue: String(target.number || ""),
        all: target.number ? "" : "1",
        view: "",
        tab: "",
        run: "",
        start: "",
      });
      setSearch("");
    } catch (e) {
      fail(e as Error);
    } finally {
      resolveBusy(false);
    }
  }
  async function changeAccount(key?: string) {
    if (busy) return;
    setError("");
    if (innerWidth < 900) setShow(false);
    retryTarget.current = { key };
    retryAs("switch");
    setBusy(true);
    try {
      if (key) await sessionApi.switchAccount({ key, owner });
      else await sessionApi.disconnect();
      home();
      await queries.resetQueries({
        queryKey: sessionOptions.queryKey,
        exact: true,
      });
    } catch (e) {
      fail(e as Error);
    } finally {
      setBusy(false);
    }
  }
  const disconnect = () => changeAccount();
  function retry() {
    setError("");
    if (retryAction === "switch") void changeAccount(retryTarget.current.key);
    else if (!owner)
      void connect(retryTarget.current.provider, retryTarget.current.host);
    else if (retryAction === "resolve") void resolve();
    else refreshWorkspace();
  }
  return {
    busy,
    resolving,
    connect,
    changeAccount,
    disconnect,
    resolve,
    retry,
  };
}
