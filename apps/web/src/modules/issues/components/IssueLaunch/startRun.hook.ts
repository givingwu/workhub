import {
  type Api,
  type Issue,
  type Preview,
  type Run,
  type T,
} from "@/models/Workspace.model";
import { useStartRecovery } from "./recovery.hook";
import { runMetrics } from "@/services/RunMetrics.service";
import { useEffect, useRef, useState } from "react";
import { MAX_CRITERIA } from "../../models/Criterion.model";

export type StartRunProps = {
  openedAt: number;
  localOnly?: boolean;
  owner: string;
  additionalBotIds?: string[];
  configured?: string[];
  issue: Issue;
  t: T;
  api: Api;
  repeat: boolean;
  disabled: boolean;
  created: (r: Run) => void;
  demo: boolean;
};
export function useStartRun({
  openedAt,
  localOnly = false,
  owner,
  configured,
  issue,
  t,
  api,
  created,
  demo,
}: StartRunProps) {
  const automatic = !demo && !localOnly && !configured?.length;
  const recovery = useStartRecovery({ owner, issue, api, created });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const recorded = useRef(false);
  const opened = useRef(false);
  function started(run: Run) {
    if (!recorded.current) {
      runMetrics(owner, demo).record(performance.now() - openedAt);
      recorded.current = true;
    }
    if (!mounted.current) return;
    if (automatic) recovery.clear();
    created(run);
  }
  const [criteria, setCriteria] = useState(() => {
    const suggested =
      configured ??
      issue.body.split("\n").flatMap((line) => {
        const match = line.match(/^\s*[-*] \[ \] (.+)/);
        return match ? [match[1].trim()] : [];
      });
    return (suggested.length ? suggested : [issue.title])
      .slice(0, MAX_CRITERIA)
      .map((text, id) => ({ id, text }));
  });
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const values = criteria.map((item) => item.text.trim());
  const invalid =
    !automatic && values.some((value) => !value || value.length > 1000);
  const inFlight = useRef(false);
  async function submit() {
    if (busy || inFlight.current || (!pending && invalid)) return;
    if (recovery.recovering) {
      if (recovery.missing) recovery.clear();
      else await recovery.check();
      return;
    }
    inFlight.current = true;
    if (!opened.current) {
      runMetrics(owner, demo).record();
      opened.current = true;
    }
    setBusy(true);
    setError("");
    const target = { repo: issue.repo, number: issue.number };
    let preview = pending;
    try {
      if (automatic) {
        started(
          await api.autostart({
            requestId: recovery.begin(),
            ...target,
            notes,
            lang: t("zh", "en") === "en" ? "en" : "zh",
            authorizeDraft: true,
          }),
        );
        return;
      }
      if (pending) {
        const result = await api.issue(target, true);
        const run = result.history.find((run) => run.id === pending.id);
        if (run) started(run);
        else {
          setPending(undefined);
          setError("STALE");
        }
        return;
      }
      preview = await api.preview({
        ...target,
        lang: t("zh", "en") === "en" ? "en" : "zh",
        criteria: values,
        notes,
        publishDraft: !demo && !localOnly,
        autoFix: !demo && !localOnly,
      });
      if (!mounted.current) return;
      started(await api.start({ ...target, id: preview.id }));
    } catch (e) {
      const code = (e as Error).message;
      if (automatic) {
        if (
          [
            "TimeoutError",
            "TypeError",
            "INVALID_RESPONSE",
            "ERROR",
            "AbortError",
          ].includes(code)
        ) {
          recovery.recover();
          return;
        }
        recovery.clear();
      }
      if (
        preview &&
        !/^(STALE|DRAFT_PLAN|DRAFT_PERMISSION|EXISTS|ACTIVE|GIT|BOT(_.*)?|CLAUDE_.*|CODEX_.*|WORKFLOW|ACCESS|AUTH|CLOSED)$/.test(
          code,
        )
      )
        setPending(preview);
      else if (preview) setPending(undefined);
      setError(code);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return {
    automatic,
    criteria,
    setCriteria,
    notes,
    setNotes,
    pending,
    busy: busy || recovery.checking,
    recovery,
    error,
    invalid,
    submit,
  };
}
