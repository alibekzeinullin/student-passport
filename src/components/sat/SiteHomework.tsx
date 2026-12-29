"use client";

import Link from "next/link";
import { fmtDeadline, type MyHomework } from "@/lib/hw-site";
import { SAT_COLORS } from "@/lib/sat-colors";

/** Статус домашки на сайте для ученика: что сделать и как дела. */
export function hwStudentStatus(h: MyHomework): { text: string; tone: string; open: boolean } {
  const open = !h.closes_at || new Date(h.closes_at) > new Date();
  const pct = h.best_score != null && h.max_score ? Math.round((100 * Number(h.best_score)) / Number(h.max_score)) : null;
  if (pct != null) {
    const ok = pct >= (h.pass_pct ?? 0);
    return { text: `${Number(h.best_score)}/${Number(h.max_score)} · ${pct}%${ok ? " ✓" : ""}${h.late ? " · поздно" : ""}`, tone: ok ? "text-emerald-700" : "text-gold", open };
  }
  if (h.in_progress) return { text: "начато — продолжить", tone: "text-gold", open };
  return open ? { text: `сдать до ${fmtDeadline(h.closes_at)}`, tone: "text-burgundy", open } : { text: "не сдано — сдать ещё можно", tone: "text-burgundy", open };
}

/** Строки «домашка на сайте» — как строки расписания, по нажатию — решать. */
export function SiteHomeworkRows({ items, compact = false }: { items: MyHomework[]; compact?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={compact ? "mt-3 space-y-2" : "space-y-2"}>
      {items.map((h) => {
        const st = hwStudentStatus(h);
        const color = h.section === "math" ? SAT_COLORS.math : SAT_COLORS.verbal;
        return (
          <li key={h.assignment_id}>
            <Link
              href={`/dashboard/homework/${h.assignment_id}`}
              className="flex items-center gap-3 rounded-xl border-l-4 bg-white/70 px-3 py-2 transition hover:bg-white"
              style={{ borderLeftColor: color }}
            >
              <span className="w-20 shrink-0 text-xs text-muted">
                <span className="block font-semibold" style={{ color }}>
                  {h.section === "math" ? "Math" : "Verbal"}
                </span>
                на сайте
              </span>
              <span className="min-w-0 flex-1 text-sm text-navy">
                <span className="line-clamp-3 break-words font-medium sm:line-clamp-1">{h.title}</span>
                <span className={`block text-xs sm:truncate ${st.tone}`}>{st.text}</span>
              </span>
              {!h.tries ? (
                <span className="shrink-0 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-gold-ink">{h.in_progress ? "Продолжить" : "Решить"}</span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
