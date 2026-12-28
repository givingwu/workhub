import { useQuery } from "@tanstack/react-query";
import { rpc } from "@/services/WorkhubApi.service";
import { runMetrics } from "@/services/RunMetrics.service";
import type { Session, T } from "@/models/Workspace.model";
import { Skeleton } from "@/components/Skeleton";
export default function RunMetrics({ session, t }: { session: Session; t: T }) {
  const { owner, demo } = session;
  const { median, started, opened } = runMetrics(owner, demo);
  const metrics = useQuery({
    queryKey: ["metrics", owner, demo],
    queryFn: ({ signal }) => rpc.metrics({ owner }, signal),
    retry: false,
  });
  const ratio = (n: number, d: number) =>
    d ? Math.round((n / d) * 100) + "% · " + n + "/" + d : "—";
  const data = metrics.data;
  return (
    <section className="panel">
      <h2>
        {t("运行指标", "Run metrics")} ·{" "}
        {demo ? t("模拟", "Demo") : t("真实", "Live")}
      </h2>
      {metrics.isPending ? (
        <Skeleton />
      ) : metrics.isError ? (
        <p role="alert">
          {t("指标读取失败", "Could not load metrics")}{" "}
          <button className="btn" onClick={() => void metrics.refetch()}>
            {t("重试", "Retry")}
          </button>
        </p>
      ) : (
        data && (
          <>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [
                  t("议题到启动 · 中位耗时", "Issue to start · median"),
                  median === null ? "—" : (median / 1000).toFixed(1) + " s",
                ],
                [
                  t("抽屉启动转化率", "Drawer conversion"),
                  ratio(started, opened),
                ],
                [
                  t("必需条件证据覆盖率", "Evidence coverage"),
                  ratio(data.traced, data.required),
                ],
                [
                  t("无进展重复分派", "Repeated assignments"),
                  String(data.repeats),
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="hint">{label}</dt>
                  <dd className="text-lg font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="hint">
              {t(
                "启动数据来自当前浏览器，耗时取最近 500 次。证据与重复分派按本账号已结束运行统计。",
                "Starts are browser-local, with the latest 500 timings. Evidence and repeats cover finished runs for this account.",
              )}{" "}
              · {data.samples} Runs
            </p>
          </>
        )
      )}
    </section>
  );
}
