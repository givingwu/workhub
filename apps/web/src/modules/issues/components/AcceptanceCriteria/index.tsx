import type { T } from "@/models/Workspace.model";
import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { MAX_CRITERIA, type Criterion } from "../../models/Criterion.model";

type AcceptanceCriteriaProps = {
  items: Criterion[];
  onChange: (items: Criterion[]) => void;
  t: T;
};

export default function AcceptanceCriteria({
  items,
  onChange,
  t,
}: AcceptanceCriteriaProps) {
  const list = useRef<HTMLOListElement>(null);
  const nextId = useRef(Math.max(...items.map((item) => item.id)) + 1);
  const focusIndex = useRef<number | null>(null);
  const full = items.length >= MAX_CRITERIA;

  useLayoutEffect(() => {
    if (focusIndex.current === null) return;
    list.current?.querySelectorAll("textarea")[focusIndex.current]?.focus();
    focusIndex.current = null;
  }, [items]);

  function insert(index: number) {
    if (full) return;
    focusIndex.current = index;
    onChange(items.toSpliced(index, 0, { id: nextId.current++, text: "" }));
  }
  function remove(index: number) {
    focusIndex.current = Math.max(0, Math.min(index, items.length - 2));
    onChange(
      items.length === 1
        ? [{ ...items[0], text: "" }]
        : items.toSpliced(index, 1),
    );
  }
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="w-full mb-3 flex items-center justify-between">
        <span className="font-semibold">
          {t("验收条件", "Acceptance criteria")}{" "}
          <span className="hint ml-1 font-normal">
            {items.length}/{MAX_CRITERIA}
          </span>
        </span>
        <button
          className="row gap-1 text-info text-[13px] font-medium min-h-8 px-1 disabled:cursor-not-allowed"
          type="button"
          disabled={full}
          onClick={() => insert(items.length)}
        >
          <Plus />
          {t("添加条件", "Add criterion")}
        </button>
      </legend>
      <ol ref={list} className="space-y-2">
        {items.map((item, index) => (
          <li
            key={item.id}
            className="flex items-start gap-2 rounded-lg border bg-paper focus-within:border-info focus-within:ring-2 focus-within:ring-info/15"
          >
            <span
              aria-hidden
              className="text-muted text-xs tabular-nums w-7 text-right pt-3"
            >
              {index + 1}.
            </span>
            <textarea
              aria-label={t("验收条件", "Criterion") + " " + (index + 1)}
              rows={1}
              required
              maxLength={1000}
              placeholder={t(
                "输入可验证的预期结果",
                "Describe a verifiable result",
              )}
              className="flex-1 field-sizing-content resize-none leading-5 min-h-10 max-h-40 py-2.5 px-0 border-0 shadow-none outline-none"
              value={item.text}
              onChange={(event) =>
                onChange(
                  items.with(index, {
                    ...item,
                    text: event.target.value.replace(/[\r\n]+/g, " "),
                  }),
                )
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                if (item.text.trim()) insert(index + 1);
              }}
            />
            <button
              type="button"
              aria-label={t("删除条件", "Remove criterion") + " " + (index + 1)}
              className="size-10 shrink-0 grid place-items-center text-muted hover:text-bad"
              onClick={() => remove(index)}
            >
              <X />
            </button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}
