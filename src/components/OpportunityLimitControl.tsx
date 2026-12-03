"use client";

import { useEffect, useState } from "react";
import { activeOpportunities, fetchDeadlines, OPPORTUNITY_LIMIT_DEFAULT } from "@/lib/deadlines";

/** Ментор: сколько возможностей ученик держит в работе и его лимит (у сильных можно поднять). */
export function OpportunityLimitControl({
  studentId,
  limit,
  onChange,
}: {
  studentId: string;
  limit: number | undefined;
  onChange: (limit: number) => void;
}) {
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchDeadlines(studentId).then(
      (l) => !cancelled && setActive(activeOpportunities(l, studentId).length),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [studentId]);
  const value = limit ?? OPPORTUNITY_LIMIT_DEFAULT;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-white/10 px-4 py-2.5 text-sm">
      <span className="text-muted">Возможностей в работе:</span>
      <span className={active !== null && active > value ? "font-semibold text-gold" : "font-semibold text-navy"}>
        {active ?? "…"} из {value}
      </span>
      <label className="flex items-center gap-2 text-muted">
        лимит
        <select
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Лимит возможностей"
          className="rounded-lg border border-white/10 bg-field px-2 py-1 text-navy"
        >
          {[3, 4, 5, 6, 7, 8, 10, 12, 15].map((n) => (
            <option key={n} value={n}>
              {n}
              {n === OPPORTUNITY_LIMIT_DEFAULT ? " (у всех)" : ""}
            </option>
          ))}
        </select>
      </label>
      <span className="text-xs text-muted">ученик сам выбирает из ленты не больше лимита; что добавляете вы — не считается</span>
    </div>
  );
}
