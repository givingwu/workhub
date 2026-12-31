import {
  type Api,
  type Issue,
  type Preview,
  type Run,
  type T,
} from "@/models/Workspace.model";
import { useStartRecovery } from "./recovery.hook";
import { runMetrics } from "@/services/RunMetrics.service";
import { useRef, useState } from "react";
import { MAX_CRITERIA } from "../../models/Criterion.model";

export type StartRunProps = {
  openedAt: number;
  legacyRetry?: boolean;
  localOnly?: boolean;
  owner: string;
  additionalBotIds?: string[];
  configured?: string[];
  issue: Issue;
  t: T;
  api: Api;
  close: () => void;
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
  const recorded = useRef(false);
  function started(run: Run) {
    if (!recorded.current && (automatic || run.id === preview?.id)) {
      runMetrics(owner, demo).record(performance.now() - openedAt);
      recorded.current = true;
    }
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
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unknown, setUnknown] = useState(false);
  const values = criteria.map((item) => item.text.trim());
  const invalid =
    !automatic && values.some((value) => !value || value.length > 1000);
  const inFlight = useRef(false);
  async function submit() {
    if (busy || inFlight.current || (!preview && invalid)) return;
    if (recovery.recovering) {
      if (recovery.missing) recovery.clear();
      else await recovery.check();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    const target = { repo: issue.repo, number: issue.number };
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
      if (!preview)
        setPreview(
          await api.preview({
            ...target,
            lang: t("zh", "en") === "en" ? "en" : "zh",
            criteria: values,
            notes,
            publishDraft: !demo && !localOnly,
            autoFix: !demo && !localOnly,
          }),
        );
      else if (unknown) {
        const result = await api.issue(target, true);
        const run = result.history.find((run) => run.id === preview.id);
        if (run) started(run);
        else {
          setUnknown(false);
          setError("STALE");
          setPreview(undefined);
        }
      } else started(await api.start({ ...target, id: preview.id }));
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
        setUnknown(true);
      else if (preview) setPreview(undefined);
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
    preview,
    setPreview,
    busy: busy || recovery.checking,
    recovery,
    error,
    unknown,
    invalid,
    submit,
  };
}
