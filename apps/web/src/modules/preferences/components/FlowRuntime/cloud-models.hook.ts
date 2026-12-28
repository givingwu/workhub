import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { sessionOptions } from "@/services/Workspace.service";
import { rpc, type Payload } from "@/services/WorkhubApi.service";

import { message } from "@/locales/workspace";
import type { Session, T } from "@/models/Workspace.model";

type Change = Omit<Payload<"cloudModels">, "owner">;
export function useCloudModels(session: Session, checking: boolean, t: T) {
  const { owner, flowRuntime } = session;
  const client = useQueryClient();
  const queryKey = ["cloudModels", owner];
  const models = useQuery({
    queryKey,
    enabled: !session.demo,
    queryFn: async ({ signal }) => {
      const result = await rpc.cloudModels({ owner }, signal);
      if (!signal.aborted && result.selected !== flowRuntime && !checking)
        void client.invalidateQueries({ queryKey: sessionOptions.queryKey });
      return result.models;
    },
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(change: Change) {
    setBusy(true);
    setError("");
    try {
      const { models: rows } = await rpc.cloudModels({ owner, ...change });
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, rows);
      return true;
    } catch (e) {
      setError(message((e as Error).message, t));
    } finally {
      setBusy(false);
    }
  }
  return { models, busy, error, setError, save };
}
