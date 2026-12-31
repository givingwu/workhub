import type { State } from "@/models/Workspace.model";
import type { MonitorFrame } from "@workhub/contracts/browser";
import { MousePointer2 } from "lucide-react";
import { useEffect, useState } from "react";

// Standalone demo fixtures. Never used for an attached repository or a verdict.
const code = [
  "  // checkout.ts",
  "  type Method = 'card' | 'bank'",
  "- const methods = ['card']",
  "+ const methods: Method[] = [",
  "+   'card',",
  "+   'bank',",
  "+ ]",
  "  ",
  "+ function transfer(total: number) {",
  "+   return { method: 'bank', total }",
  "+ }",
];
const tests = [
  "$ test refund",
  "RUN  refund.spec.ts",
  "✓ single request",
  "✓ duplicate request",
  "✓ concurrent retry",
  "✓ expired key",
  "4 passed · 0 failed",
];
export function useDemoPreview(s: State, demo: boolean) {
  const [tick, setTick] = useState(0);
  const kind =
    demo && s.status === "running" && s.number === 104
      ? "browser"
      : demo && s.status === "running" && s.number === 91
        ? "code"
        : demo && s.status === "review" && s.number === 98
          ? "tests"
          : undefined;
  useEffect(() => {
    if (!kind) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = setInterval(
      () => {
        if (!document.hidden && !reduced.matches) setTick((n) => n + 1);
      },
      kind === "browser" ? 1100 : 600,
    );
    return () => clearInterval(timer);
  }, [kind]);
  if (!kind) return [];
  const lines =
    kind === "code"
      ? code
      : kind === "tests"
        ? tests
        : ["Open refund", "Select amount", "Apply limit", "Check summary"];
  const end = Math.min(lines.length, (tick % (lines.length + 2)) + 1);
  return lines.slice(0, end).map((text, i): MonitorFrame => ({
    id: s.id,
    kind,
    seq: i + 1,
    at: 0,
    text: kind === "code" ? lines.slice(0, i + 1).join("\n") : text,
  }));
}
export function DemoBrowser({ step }: { step: number }) {
  return (
    <span className="relative block w-full aspect-[16/9] bg-[#e8edf5] p-[6%] text-slate-900 text-[5cqw]">
      <span className="block bg-white rounded-lg px-[7%] py-[4%] shadow-md">
        <strong className="block">Refund limit</strong>
        <span className="flex gap-2 my-[4%]">
          {[50, 100, 200].map((value) => (
            <span
              key={value}
              className={
                "px-[5%] py-[1%] rounded border " +
                (step >= 2 && value === 100
                  ? "bg-blue-100 border-blue-500"
                  : "border-slate-200")
              }
            >
              {value}
            </span>
          ))}
        </span>
        <span
          className={
            "block text-white rounded text-center py-[2%] " +
            (step >= 3 ? "bg-emerald-600" : "bg-blue-600")
          }
        >
          {step >= 3 ? "✓ Saved · 100" : "Apply"}
        </span>
      </span>
      <MousePointer2
        className={
          "absolute size-[10%] fill-black text-white motion-safe:transition-all duration-500 " +
          (step === 1
            ? "left-[20%] top-[15%]"
            : step === 2
              ? "left-[48%] top-[44%]"
              : "left-[60%] top-[65%]")
        }
      />
    </span>
  );
}
