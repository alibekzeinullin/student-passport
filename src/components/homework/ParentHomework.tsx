"use client";

import { useEffect, useState } from "react";
import { todayLocal } from "@/lib/api-client";
import { fmtDue, HW_STATUS_LABELS, loadParentHomework, summarize, type ParentHwRow } from "@/lib/homework";

/** Родителю: сколько заданий сделано и что сейчас открыто (без ответов и комментариев). */
export function ParentHomework({ token }: { token: string }) {
  const [rows, setRows] = useState<ParentHwRow[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadParentHomework(token).then(
      (r) => !cancelled && setRows(r),
      () => !cancelled && setRows([]),
    );
    return () => {
      cancelled = true;
    };
  }, [token]);
  if (!rows || rows.length === 0) return null;
  const today = todayLocal();
  const s = summarize(rows, today);
  const open = rows
    .filter((r) => r.mentor_mark !== "done")
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  return (
    <section className="sp-glass rounded-3xl border px-5 py-5 sm:px-6" aria-label="Домашка">
      <h3 className="text-lg text-navy">Домашка</h3>
      <p className="mt-1 text-sm text-muted">
        Всего заданий {s.total}: принято на встрече {s.accepted}
        {s.submitted ? `, сдано и ждёт встречи ${s.submitted}` : ""}
        {s.overdue ? `, просрочено ${s.overdue}` : ""}.
        {(() => {
          const q = rows.filter((r) => r.mentor_mark === "done" && r.quality).map((r) => r.quality as number);
          return q.length ? ` Среднее качество: ${(Math.round((q.reduce((a, b) => a + b, 0) / q.length) * 10) / 10).toString().replace(".0", "")}/5.` : "";
        })()}
      </p>
      {open.length ? (
        <ul className="mt-3 space-y-1.5 text-sm">
          {open.map((r) => {
            const late = r.status !== "done" && r.due_date && r.due_date < today;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-white/[0.06] pt-1.5">
                <span className="min-w-0 flex-1 text-navy">{r.title}</span>
                <span className={late ? "text-[#f3b8c3]" : "text-muted"}>
                  {late ? "просрочено" : HW_STATUS_LABELS[r.status].toLowerCase()} · {fmtDue(r.due_date)}
                  {r.carry_count ? ` · перенесено ${r.carry_count}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-emerald-300">Все задания сделаны.</p>
      )}
    </section>
  );
}
