"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { fetchDeadlines, fetchDeadlinesByParentToken, type Deadline } from "@/lib/deadlines";
import { buildPortfolio, GROUP_ORDER, loadPortfolio, loadPortfolioByParentToken, type PortfolioEntry } from "@/lib/portfolio";
import type { StudentProfile } from "@/lib/types";
import { fetchWorks, fetchWorksByParentToken, type StudentWork } from "@/lib/works";

/** Напечатать портфолио (в браузере — «Сохранить как PDF») на светлом фоне. */
function printSheet() {
  const root = document.documentElement;
  const prev = root.dataset.theme;
  root.dataset.theme = "sat";
  window.setTimeout(() => {
    window.print();
    if (prev) root.dataset.theme = prev;
    else delete root.dataset.theme;
  }, 50);
}

/** Кнопка «Скачать PDF» и лист портфолио, который виден только при печати. Правят записи в ActivitiesHonors. */
export function PortfolioView({ student, mode, parentToken }: { student: StudentProfile; mode: "student" | "admin" | "parent"; parentToken?: string }) {
  const [entries, setEntries] = useState<PortfolioEntry[]>([]);
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    const byToken = mode === "parent" && parentToken;
    const [items, deadlines, works] = await Promise.all([
      byToken ? loadPortfolioByParentToken(parentToken) : loadPortfolio(student.id),
      (byToken ? fetchDeadlinesByParentToken(parentToken) : fetchDeadlines(student.id)).catch(() => [] as Deadline[]),
      (byToken ? fetchWorksByParentToken(parentToken) : fetchWorks(student.id)).catch(() => [] as StudentWork[]),
    ]);
    flushSync(() => {
      setEntries(buildPortfolio({ student, deadlines, works, items }));
      setBusy(false);
    });
    printSheet();
  };

  const groups = GROUP_ORDER.map((g) => [g, entries.filter((e) => e.group === g)] as const).filter(([, list]) => list.length);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-muted">Всё, что пригодится для поступления. Activities и Honors попадают в PDF после подтверждения ментора.</p>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void download()}>
          {busy ? "Готовлю…" : "Скачать PDF"}
        </Button>
      </div>
      <section className="hidden print:block" aria-label="Портфолио для печати">
        <div className="border-b border-navy/10 pb-3">
          <p className="text-xs uppercase tracking-[0.16em] text-gold">TODAY Scholars · Портфолио</p>
          <h3 className="mt-1 text-2xl font-light text-navy">
            {student.firstName} {student.lastName}
          </h3>
          <p className="text-sm text-muted">{[student.className && `${student.className} класс`, student.school].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="mt-4 space-y-5">
          {groups.map(([group, list]) => (
            <div key={group}>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{group}</p>
              <ul className="mt-2 space-y-2.5">
                {list.map((e) => (
                  <li key={e.key} className="break-inside-avoid border-b border-navy/10 py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="font-semibold text-navy">{e.title}</p>
                      <span className="text-xs text-muted">{e.period}</span>
                    </div>
                    {e.detail ? <p className="text-sm text-muted">{e.detail}</p> : null}
                    {e.result ? <p className="mt-0.5 whitespace-pre-wrap text-sm text-navy">{e.result}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
