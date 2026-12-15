"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useSatTheme } from "@/lib/sat-theme";
import { ackLesson, addDays, fmtDay, isoDate, loadAcks, loadStudentUpcoming, mondayOf, WEEKDAYS, type LessonRow } from "@/lib/lessons";
import { loadMyTests, type MyTest } from "@/lib/tests";
import { useLive } from "@/lib/live";
import { SAT_COLORS, SAT_EVENT_LABELS, type SatEventType } from "@/lib/sat-colors";
import { buildScheduleItems, ScheduleList } from "@/components/sat/StudentSchedule";
import { loadMySatTeachers, type SatTeacher } from "@/lib/sat-feedback";
import { loadMyExtraLessons, type MyExtraLesson } from "@/lib/extra";

/** Всё расписание SAT ученика: по неделям, по дням, с фильтром по виду (Math, Verbal, практисы, моки…). */
export default function StudentSchedulePage() {
  useSatTheme(true);
  const today = isoDate(new Date());
  const [weekStart, setWeekStart] = useState(() => mondayOf(today));
  const [lessons, setLessons] = useState<LessonRow[] | null>(null);
  const [tests, setTests] = useState<MyTest[]>([]);
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<SatEventType>>(new Set());
  const [teachers, setTeachers] = useState<SatTeacher[]>([]);
  const [extras, setExtras] = useState<MyExtraLesson[]>([]);
  useEffect(() => {
    void loadMySatTeachers().then(setTeachers);
    void loadMyExtraLessons().then(setExtras);
  }, []);
  const weekEnd = addDays(weekStart, 6);

  const load = useCallback(async () => {
    const [ls, ts] = await Promise.all([loadStudentUpcoming(weekStart, weekEnd), loadMyTests()]);
    const sat = ls.filter((l) => l.groups?.course_id === "sat");
    setLessons(sat);
    setTests(ts);
    const m = await loadAcks(sat.filter((l) => l.kind === "office_hours").map((l) => l.id));
    setAcked(new Set(Array.from(m.keys())));
  }, [weekStart, weekEnd]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useLive(["lessons", "test_assignments"], () => void load());

  const items = useMemo(
    () => (lessons ? buildScheduleItems(lessons, tests, weekStart < today ? today : weekStart, weekEnd, extras).filter((x) => x.date >= weekStart) : []),
    [lessons, tests, weekStart, weekEnd, today, extras],
  );
  const types = Array.from(new Set(items.map((x) => x.type)));
  const shown = items.filter((x) => !hidden.has(x.type));
  const onAck = async (id: string) => {
    try {
      await ackLesson(id);
      setAcked((prev) => new Set(prev).add(id));
    } catch (err) {
      // в предпросмотре сотрудника отметка не сохраняется — просто ничего не меняем
      console.warn((err as Error).message);
    }
  };

  return (
    <RequireAuth role="student">
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <Link href="/dashboard" className="text-sm text-muted hover:text-navy">
          ← В кабинет
        </Link>
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy">Расписание</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setWeekStart(addDays(weekStart, -7))} className="rounded-full border border-navy/15 px-3 py-1.5 text-sm text-navy hover:border-gold" aria-label="Прошлая неделя">
            ←
          </button>
          <h3 className="min-w-[11rem] text-center text-lg text-navy">{weekStart === mondayOf(today) ? "Эта неделя" : `${fmtDay(weekStart)} — ${fmtDay(weekEnd)}`}</h3>
          <button type="button" onClick={() => setWeekStart(addDays(weekStart, 7))} className="rounded-full border border-navy/15 px-3 py-1.5 text-sm text-navy hover:border-gold" aria-label="Следующая неделя">
            →
          </button>
          {weekStart !== mondayOf(today) ? (
            <button type="button" onClick={() => setWeekStart(mondayOf(today))} className="text-sm text-muted hover:text-navy hover:underline">
              сегодня
            </button>
          ) : null}
        </div>

        {types.length ? (
          <div className="flex flex-wrap gap-2" aria-label="Фильтр">
            {types.map((t) => {
              const off = hidden.has(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={!off}
                  onClick={() =>
                    setHidden((h) => {
                      const n = new Set(h);
                      if (off) n.delete(t);
                      else n.add(t);
                      return n;
                    })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${off ? "border-navy/15 text-muted opacity-60" : "text-white"}`}
                  style={off ? undefined : { background: SAT_COLORS[t], borderColor: SAT_COLORS[t] }}
                >
                  {SAT_EVENT_LABELS[t]}
                </button>
              );
            })}
          </div>
        ) : null}

        {!lessons ? (
          <p className="text-muted">Загрузка…</p>
        ) : (
          <div className="space-y-4">
            {WEEKDAYS.map((label, i) => {
              const day = addDays(weekStart, i);
              const list = shown.filter((x) => x.date === day);
              return (
                <section key={day} className={`sp-glass rounded-3xl border px-5 py-4 ${day === today ? "border-gold/60" : ""} ${day < today ? "opacity-60" : ""}`}>
                  <p className={`text-sm font-semibold ${day === today ? "text-gold" : "text-navy"}`}>
                    {label}, {fmtDay(day)}
                    {day === today ? " · сегодня" : ""}
                  </p>
                  <div className="mt-2">{list.length ? <ScheduleList items={list} today={today} acked={acked} onAck={onAck} showDate={false} teachers={teachers} /> : <p className="text-sm text-muted">—</p>}</div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </RequireAuth>
  );
}
