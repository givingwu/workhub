import { useLayoutEffect, useRef } from "react";
export function useCardMotion() {
  const board = useRef<HTMLDivElement>(null);
  const previous = useRef(
    new Map<string, { x: number; y: number; stage?: string }>(),
  );
  useLayoutEffect(() => {
    const next = new Map<string, { x: number; y: number; stage?: string }>();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const container = board.current!;
    const origin = container.getBoundingClientRect();
    for (const card of container.querySelectorAll<HTMLElement>("[data-task]")) {
      const id = card.dataset.task!;
      const rect = card.getBoundingClientRect();
      const pos = {
        x: rect.x - origin.x + container.scrollLeft,
        y: rect.y - origin.y + container.scrollTop,
        stage: card.dataset.stage,
      };
      next.set(id, pos);
      const old = previous.current.get(id);
      if (
        !old ||
        old.stage === pos.stage ||
        reduced ||
        card.getAnimations().length ||
        (old.x === pos.x && old.y === pos.y)
      )
        continue;
      card.animate(
        [
          {
            transform:
              "translate(" +
              (old.x - pos.x) +
              "px," +
              (old.y - pos.y) +
              "px) rotate(-2deg)",
            zIndex: 3,
          },
          { transform: "none", zIndex: 3 },
        ],
        { duration: 480, easing: "cubic-bezier(.22,.78,.22,1)" },
      );
    }
    previous.current = next;
  });
  return board;
}
