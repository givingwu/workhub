import {
  type Attempt,
  type RunState,
  type StepDef,
} from "@workhub/contracts/contracts.mts";
import type { Storage } from "@workhub/database/store.mts";

export function createRunJournal(
  storage: Pick<
    Storage,
    "commit" | "artifact" | "registerProcessLog" | "readArtifact"
  >,
) {
  function event(
    state: RunState,
    step: string,
    type: string,
    message: string,
    payload?: unknown,
    attemptId?: string,
  ) {
    if (state.status === "cancelling" && type !== "run.cancelled") return;
    storage.commit(state, { step, type, message, payload, attemptId });
  }
  function artifact(
    state: RunState,
    attempt: Attempt | undefined,
    kind: string,
    text: string,
  ) {
    const a = storage.artifact(state.id, attempt?.id, kind, text);
    state.artifacts.push(a);
    attempt?.outputRefs.push(a.id);
    return a;
  }
  function processArtifact(
    state: RunState,
    attempt: Attempt | undefined,
    log: { relativePath: string; digest: string; size: number } | undefined,
  ) {
    if (!log) return undefined;
    const artifact = storage.registerProcessLog(state.id, attempt?.id, log);
    state.artifacts.push(artifact);
    attempt?.outputRefs.push(artifact.id);
    return artifact;
  }
  function validateEvidenceArtifacts(state: RunState) {
    if (state.review && !state.reviewArtifactIds?.length)
      throw Error("Independent review artifact identity is unknown");
    for (const id of [
      ...state.evidence.flatMap((e) => e.artifactIds),
      ...(state.reviewArtifactIds || []),
    ]) {
      const artifact = state.artifacts.find((a) => a.id === id);
      if (!artifact)
        throw Error("Evidence or independent review artifact is missing");
      storage.readArtifact(artifact);
    }
  }
  function recordPath(state: RunState, step: StepDef, attempt: Attempt) {
    event(
      state,
      step.id,
      "path.recorded",
      "Recorded effective executed step",
      {
        definition: structuredClone(step),
        artifactIds: [...attempt.outputRefs],
        approvalIds: state.approvals
          .filter(
            (a) =>
              a.status === "approved" &&
              (a.attemptId === attempt.id ||
                state.events.some(
                  (e) =>
                    e.type === "approval.requested" &&
                    (
                      e.payload as {
                        approvalId?: string;
                        spec?: { repair?: StepDef };
                      }
                    )?.approvalId === a.id &&
                    (e.payload as { spec?: { repair?: StepDef } })?.spec?.repair
                      ?.id === step.id,
                )),
          )
          .map((a) => a.id),
      },
      attempt.id,
    );
  }
  return {
    event,
    artifact,
    processArtifact,
    validateEvidenceArtifacts,
    recordPath,
  };
}
export type RunJournal = ReturnType<typeof createRunJournal>;
