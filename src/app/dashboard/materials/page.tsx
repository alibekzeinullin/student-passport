"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useSatTheme } from "@/lib/sat-theme";
import { useAuth } from "@/context/AuthContext";
import { useLive } from "@/lib/live";
import { SatSubPageShell } from "@/components/sat/StudentSatParts";
import { StudentMaterialTabs } from "@/components/materials/StudentMaterialTabs";
import { MaterialHomework } from "@/components/materials/MaterialHomework";
import { FILE_LABEL, loadMyMaterials, SUBJECT_LABEL, type MyMaterial } from "@/lib/materials";
import { SAT_COLORS } from "@/lib/sat-colors";

function dayTitle(date: string): { day: string; week: string } {
  const d = new Date(`${date}T12:00:00`);
  return { day: d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }), week: d.toLocaleDateString("ru-RU", { weekday: "long" }) };
}
const pagesText = (n: number | null, kind: string) => {
  if (!n) return "";
  const a = n % 10, b = n % 100;
  const form = a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2;
  return `${n} ${(kind === "slides" ? ["слайд", "слайда", "слайдов"] : ["страница", "страницы", "страниц"])[form]}`;
};

/** Материалы уроков SAT по датам: Verbal и Math отдельно. Будущие уроки база ученику не отдаёт. */
export default function StudentMaterialsPage() {
  useSatTheme(true);
  const { user } = useAuth();
  const [data, setData] = useState<{ items: MyMaterial[]; next: string | null } | null>(null);
  const [error, setError] = useState("");
  const [todo, setTodo] = useState(false);
  const [rev, setRev] = useState(0);
  useLive(["lessons", "test_assignments"], () => setRev((r) => r + 1));

  useEffect(() => {
    if (!user?.studentId) return;
    let cancelled = false;
    loadMyMaterials()
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && setError((err as Error).message));
    return () => {
      cancelled = true;
    };
  }, [user?.studentId, rev]);

  const waiting = (data?.items ?? []).filter((m) => m.homework && m.homework.score === null);
  const shown = todo ? waiting : (data?.items ?? []);
  const dates = [...new Set(shown.map((m) => m.date))];

  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Материалы">
        <StudentMaterialTabs active="lessons" />
        {error ? <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</p> : null}
        {!data && !error ? <p className="text-muted">Загрузка…</p> : null}
        {data?.next ? (
          <p className="rounded-2xl border border-dashed border-navy/25 px-4 py-3 text-sm text-muted">
            <span className="font-semibold text-navy">Следующий урок: {new Date(`${data.next}T12:00:00`).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" })}.</span> Материалы
            появятся здесь, когда их откроют на занятии.
          </p>
        ) : null}
        {waiting.length ? (
          <button
            type="button"
            aria-pressed={todo}
            onClick={() => setTodo((v) => !v)}
            className={`min-h-11 rounded-full border px-4 text-sm ${todo ? "border-gold bg-gold/15 font-semibold text-navy" : "border-navy/15 text-navy hover:border-gold"}`}
          >
            {todo ? "✓ " : ""}Не сдано: {waiting.length}
          </button>
        ) : null}
        {data && !data.items.length ? <p className="sp-glass rounded-3xl border px-5 py-5 text-sm text-muted">Материалов пока нет. Они появятся после первых уроков.</p> : null}
        {dates.map((date) => {
          const t = dayTitle(date);
          return (
            <section key={date} className="sp-glass rounded-3xl border px-4 py-5 sm:px-6" aria-label={`Материалы ${t.day}`}>
              <h3 className="flex flex-wrap items-baseline gap-x-2 text-xl font-semibold text-navy">
                {t.day} <span className="text-sm font-normal text-muted">{t.week}</span>
              </h3>
              <div className="mt-4 grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
                {shown
                  .filter((m) => m.date === date)
                  .map((m) => (
                    <article key={m.lesson_id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-navy/10 bg-white" aria-label={`${SUBJECT_LABEL[m.subject]} ${t.day}`}>
                      <div className="px-4 py-3" style={{ background: `${SAT_COLORS[m.subject]}14` }}>
                        <p className="text-sm font-semibold" style={{ color: SAT_COLORS[m.subject] }}>
                          {SUBJECT_LABEL[m.subject]}
                        </p>
                        <h4 className="break-words text-lg font-semibold text-navy">{m.topic || "Урок"}</h4>
                      </div>
                      <ul className="flex-1 px-4">
                        {m.files.map((f) => (
                          <li key={f.id} className="border-b border-navy/10 last:border-b-0">
                            <Link href={`/dashboard/materials/${m.lesson_id}?file=${f.id}`} className="flex min-h-14 items-center justify-between gap-3 py-2 text-navy hover:text-gold">
                              <span className="min-w-0">
                                {FILE_LABEL[f.kind]}
                                <span className="block truncate text-xs text-muted">{[m.files.filter((x) => x.kind === f.kind).length > 1 ? f.title : "", pagesText(f.pages, f.kind)].filter(Boolean).join(" · ")}</span>
                              </span>
                              <span className="shrink-0 text-sm font-semibold text-gold">Открыть</span>
                            </Link>
                          </li>
                        ))}
                        {!m.files.length ? <li className="py-4 text-sm text-muted">Файлов к уроку нет.</li> : null}
                      </ul>
                      {m.homework ? <MaterialHomework hw={m.homework} /> : null}
                    </article>
                  ))}
              </div>
            </section>
          );
        })}
      </SatSubPageShell>
    </RequireAuth>
  );
}
