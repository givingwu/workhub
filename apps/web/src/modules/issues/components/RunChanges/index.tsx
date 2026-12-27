import { Skeleton } from "@/components/Skeleton";
import { lazy, Suspense } from "react";
import { type T, type Run } from "@/models/Workspace.model";

const DiffView = lazy(() => import("../DiffView"));
export default function RunChanges({
  r,
  t,
  patch = false,
}: {
  r: Run;
  t: T;
  patch?: boolean;
}) {
  if (!patch && r.diffUnavailable) return null;
  const text = patch ? r.pending?.patch : r.diff;
  if (!text) return <p>{t("暂无已应用的变更", "No applied changes")}</p>;
  return (
    <Suspense fallback={<Skeleton kind="diff" />}>
      <DiffView scope={r.id + (patch ? ".pending" : "")} text={text} t={t} />
    </Suspense>
  );
}
