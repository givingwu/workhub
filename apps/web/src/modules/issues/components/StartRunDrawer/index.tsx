import DeliveryPreview from "../DeliveryPreview";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@workhub/ui/button.tsx";
import { Capability } from "@/components/Execution";
import { useEffect, useRef, useState } from "react";
import { X, Route } from "lucide-react";
import { message } from "@/locales/workspace";
import {
  type T,
  type Issue,
  type Run,
  type Preview,
  type Api,
  key,
} from "@/models/Workspace.model";
import { useQuery } from "@tanstack/react-query";
import { capabilityOptions } from "@/services/Workspace.service";
import IssueBody from "../IssueBody";
import RunSnapshot from "../RunSnapshot";

export default function StartRunDrawer({
  additionalBotIds = [],
  owner,
  configured,
  issue,
  t,
  api,
  close,
  created,
  demo,
}: {
  owner: string;
  additionalBotIds?: string[];
  configured?: string[];
  issue: Issue;
  t: T;
  api: Api;
  close: () => void;
  created: (r: Run) => void;
  demo: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const suggested =
    configured ??
    issue.body
      .split("\n")
      .filter((s) => /^\s*[-*] \[ \] /.test(s))
      .map((s) => s.replace(/^\s*[-*] \[ \] /, ""))
      .slice(0, 30);
  const [criteria, setCriteria] = useState(
      (suggested.length ? suggested : [issue.title]).join("\n"),
    ),
    [publishDraft, setPublishDraft] = useState(false),
    [notes, setNotes] = useState(""),
    [preview, setPreview] = useState<Preview>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [unknown, setUnknown] = useState(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const capabilities = useQuery({
    ...capabilityOptions(owner),
    enabled: !preview,
  });
  const capError = capabilities.error?.message;
  const candidates = capabilities.data && [
    ...capabilities.data.candidates,
    ...(capabilities.data.roster ?? []).filter(
      (b) =>
        additionalBotIds.includes(b.id) &&
        !capabilities.data.candidates.some((c) => c.id === b.id),
    ),
  ];
  const incomplete =
    candidates &&
    candidates.length !==
      capabilities.data!.candidates.length + additionalBotIds.length;
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    const target = { repo: issue.repo, number: issue.number };
    try {
      if (!preview)
        setPreview(
          await api.preview({
            ...target,
            lang: t("zh", "en") === "en" ? "en" : "zh",
            criteria: criteria
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean),
            notes,
            publishDraft,
          }),
        );
      else if (unknown) {
        const result = await api.issue(target, true);
        const run = result.history.find((run) => run.id === preview.id);
        if (run) created(run);
        else {
          setUnknown(false);
          setError("STALE");
          setPreview(undefined);
        }
      } else created(await api.start({ ...target, id: preview.id }));
    } catch (e) {
      const code = (e as Error).message;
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
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="start"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className="flex flex-col h-full"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="p-6 space-y-5 overflow-auto grow">
          <div className="row justify-between">
            <h2 id="start" className="text-xl">
              {preview
                ? t("确认执行范围", "Confirm scope")
                : t("启动运行", "Start run")}
            </h2>
            <button
              type="button"
              disabled={busy}
              aria-label="Close"
              onClick={close}
            >
              <X />
            </button>
          </div>
          <p className="hint">
            {key(issue)}　/　{demo ? "Demo" : "Local Runner"}
          </p>
          <h2>{issue.title}</h2>
          <details>
            <summary>{t("议题原文", "Issue description")}</summary>
            <IssueBody issue={issue} t={t} />
          </details>
          {preview ? (
            <>
              <section className="panel">
                <RunSnapshot r={preview} t={t} />
              </section>
              <h2>{t("验收条件", "Criteria")}</h2>
              {preview.criteria.map((s, i) => (
                <p key={i}>
                  {i + 1}.　{s}
                </p>
              ))}
              <DeliveryPreview preview={preview} t={t} />
              <p className="whitespace-pre-wrap">{notes}</p>
              <p className="text-warn">
                {demo
                  ? t("仅模拟执行", "Simulation only")
                  : preview.runtime?.startsWith("Qoder Cloud Agents")
                    ? t(
                        "确认后，Qoder 将收到议题、备注、验收条件、Bot 指令、执行记录和检查输出，可能包含代码并产生费用。Bot 仍在本机执行。",
                        "Qoder will receive the issue, notes, criteria, Bot instructions, history and check output. These may include code and incur charges. Bots still run locally.",
                      )
                    : t(
                        "将在本机创建隔离副本，由 FlowAgent 和各 Bot 选用的 CLI 处理议题和相关代码。",
                        "Creates an isolated checkout. The CLIs selected for FlowAgent and its Bots will process the issue and relevant code.",
                      )}
              </p>
            </>
          ) : (
            <>
              <details className="panel">
                <summary>
                  <Route className="inline mr-2" />
                  FlowAgent · {t("自动分派", "Auto assign")}
                </summary>
                <p>
                  {t(
                    "根据任务和上轮结果选择分析、修复、已配置的检查或复核。",
                    "Selects research, fix, diff checks or review based on observations.",
                  )}
                </p>
                <b>
                  Local Runner ·{" "}
                  {additionalBotIds.length
                    ? t("可用候选", "Available Bots")
                    : t("可用角色", "Available roles")}{" "}
                  {candidates
                    ? candidates.filter((c) => c.available).length +
                      "/" +
                      candidates.length
                    : null}
                </b>
                {incomplete && (
                  <p className="text-bad" role="alert">
                    {message("BOT_POOL", t)}
                  </p>
                )}
                {capError ? (
                  <div role="alert" className="text-bad">
                    {message(capError, t)}{" "}
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void capabilities.refetch()}
                      disabled={capabilities.isFetching}
                    >
                      {t("重试", "Retry")}
                    </button>
                  </div>
                ) : (
                  !candidates && <Skeleton />
                )}
                {candidates?.map((bot) => (
                  <div key={bot.id} className="border-t pt-3">
                    <Capability {...{ bot, t }} />
                  </div>
                ))}
              </details>
              {!demo && (
                <label className="block font-medium">
                  {t("交付方式", "Delivery")}
                  <select
                    className="mt-2 block w-full"
                    value={publishDraft ? "draft" : "local"}
                    onChange={(e) =>
                      setPublishDraft(e.target.value === "draft")
                    }
                  >
                    <option value="local">{t("仅本地", "Local only")}</option>
                    <option value="draft">
                      {t(
                        "验收后创建或更新草稿",
                        "Create or update draft after acceptance",
                      )}{" "}
                      ·{" "}
                      {issue.url.startsWith("https://github.com/")
                        ? "PR"
                        : "MR"}
                    </option>
                  </select>
                </label>
              )}
              <label className="block font-medium">
                {t("补充说明（可选）", "Additional instructions (optional)")}
                <textarea
                  className="block w-full mt-2 font-normal"
                  rows={4}
                  maxLength={5000}
                  placeholder={t(
                    "补充目标、约束或注意事项…",
                    "Goals or constraints…",
                  )}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
              <label className="block font-medium">
                {t("验收条件", "Acceptance criteria")}
                <textarea
                  required
                  className="block w-full mt-2 font-normal leading-7"
                  rows={5}
                  value={criteria}
                  onChange={(e) => setCriteria(e.target.value)}
                />
              </label>
              <p className="hint">
                {t(
                  "每行一条，可编辑。请确认每项均可验证。",
                  "Edit one per line. Make sure each is verifiable.",
                )}
              </p>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="text-bad px-6 py-2">
            {message(error, t)}
          </p>
        )}
        <footer className="row justify-end border-t px-6 py-4">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              preview && !unknown ? setPreview(undefined) : close()
            }
          >
            {preview && !unknown ? t("返回", "Back") : t("取消", "Cancel")}
          </Button>
          <Button disabled={busy} type="submit">
            {busy ? (
              <Skeleton kind="line" />
            ) : unknown ? (
              t("核对启动结果", "Check result")
            ) : preview ? (
              t("确认并启动", "Confirm and start")
            ) : (
              t("预览并确认", "Preview")
            )}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
