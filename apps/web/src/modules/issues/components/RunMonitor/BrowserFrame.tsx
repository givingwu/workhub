import { MousePointer2 } from "lucide-react";
import type { MonitorFrame } from "@workhub/contracts/browser";
export function BrowserFrame({
  frame,
  animate,
}: {
  frame: MonitorFrame;
  animate: boolean;
}) {
  const { target } = frame;
  const clicking = frame.text.includes(" · click ");
  return (
    <span className="flex min-h-0 flex-1 items-center justify-center [container-type:size] overflow-hidden">
      <span
        className="relative block"
        style={
          target
            ? {
                width:
                  "min(100cqw," + (100 * target.width) / target.height + "cqh)",
                aspectRatio: target.width + "/" + target.height,
              }
            : { width: "100%", height: "100%" }
        }
      >
        <img
          className="block size-full object-contain"
          src={"data:image/jpeg;base64," + frame.image}
          alt={frame.text}
        />
        {target && (
          <span
            aria-hidden="true"
            className={
              "absolute pointer-events-none " +
              (animate
                ? "motion-safe:transition-[left,top] motion-safe:duration-300"
                : "")
            }
            style={{
              left: (target.x / target.width) * 100 + "%",
              top: (target.y / target.height) * 100 + "%",
            }}
          >
            <span
              className={
                "absolute size-[4cqw] -translate-1/2 rounded-full border-2 border-amber-300 bg-amber-300/30 " +
                (animate && clicking
                  ? "motion-safe:animate-ping [animation-iteration-count:1]"
                  : "")
              }
            />
            <MousePointer2 className="absolute size-[3cqw] -translate-[15%] fill-white text-black drop-shadow-lg" />
          </span>
        )}
      </span>
    </span>
  );
}
