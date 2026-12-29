"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useSatTheme } from "@/lib/sat-theme";
import { ackLesson, addDays, fmtDay, hhmm, isoDate, loadAcks, loadStudentUpcoming, mondayOf, WEEKDAYS, type LessonRow } from "@/lib/lessons";
import { loadMyTests, type MyTest } from "@/lib/tests";
import { useLive } from "@/lib/live";
import { SAT_COLORS, SAT_EVENT_LABELS, type SatEventType } from "@/lib/sat-colors";
import { buildScheduleItems, lessonTeacher, ScheduleList, type ScheduleItem } from "@/components/sat/StudentSchedule";
import { loadMySatTeachers, type SatTeacher } from "@/lib/sat-feedback";
import { loadMyExtraLessons, type MyExtraLesson } from "@/lib/extra";

type View = "month" | "week" | "day";

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

/** Первое число месяца, в котором лежит дата */
function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}
function shiftMonth(iso: string, n: number): string {
  const [y, m] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  return isoDate(d);
}
function dayNum(iso: string): number {
  return Number(iso.slice(8, 10));
}
function dayLong(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/** Короткая подпись события для сетки: «Math · Ануар ұстаз», «Мок · Mock 3» */
function shortTitle(it: ScheduleItem, teachers: SatTeacher[]): string {
  const l = it.lesson;
  if (!l) return it.title ?? SAT_EVENT_LABELS[it.type];
  if (l.kind === "office_hours") return `Office hours${l.title && l.title !== "Office hours" ? ` · ${l.title}` : ""}`;
  if (l.kind === "info_session" || l.kind === "mock") return `${SAT_EVENT_LABELS[it.type]}${l.title ? ` · ${l.title}` : ""}`;
  return [l.title || SAT_EVENT_LABELS[it.type], lessonTeacher(l, teachers)].filter(Boolean).join(" · ");
}
/** Подстрочник: отменено, перенос, тема, «лично для вас» */
function itemSub(it: ScheduleItem): string {
  const l = it.lesson;
  if (!l) return it.sub ?? "";
  const cancelled = l.status === "cancelled";
  const personal = l.kind === "office_hours" && Boolean(l.student_ids?.length);
  return [cancelled ? "отменено" : "", l.moved_from && !cancelled ? `перенесено с ${l.moved_from}` : "", l.topic, personal && !cancelled ? "лично для вас" : ""].filter(Boolean).join(" · ");
}
function itemTime(it: ScheduleItem): string {
  return it.lesson ? hhmm(it.lesson.starts_at) : (it.time ?? "");
}

/** Всё расписание SAT ученика: месяц, неделя или день — как в календаре; фильтр по виду (Math, Verbal, практисы…). */
export default function StudentSchedulePage() {
  useSatTheme(true);
  const today = isoDate(new Date());
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(today);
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

  // диапазон на экране: месяц — целыми неделями (с понедельника по воскресенье)
  const [from, to] = useMemo(() => {
    if (view === "day") return [anchor, anchor];
    if (view === "week") {
      const m = mondayOf(anchor);
      return [m, addDays(m, 6)];
    }
    const first = mondayOf(monthStart(anchor));
    const last = addDays(shiftMonth(anchor, 1), -1);
    return [first, addDays(mondayOf(last), 6)];
  }, [view, anchor]);

  const load = useCallback(async () => {
    const [ls, ts] = await Promise.all([loadStudentUpcoming(from, to), loadMyTests()]);
    const sat = ls.filter((l) => l.groups?.course_id === "sat");
    setLessons(sat);
    setTests(ts);
    const m = await loadAcks(sat.filter((l) => l.kind === "office_hours").map((l) => l.id));
    setAcked(new Set(Array.from(m.keys())));
  }, [from, to]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useLive(["lessons", "test_assignments"], () => void load());

  const items = useMemo(
    () => (lessons ? buildScheduleItems(lessons, tests, from < today ? today : from, to, extras).filter((x) => x.date >= from) : []),
    [lessons, tests, from, to, today, extras],
  );
  const types = Array.from(new Set(items.map((x) => x.type)));
  const shown = items.filter((x) => !hidden.has(x.type));
  const byDay = useMemo(() => {
    const m = new Map<string, ScheduleItem[]>();
    for (const it of shown) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [shown]);
  const onAck = async (id: string) => {
    try {
      await ackLesson(id);
      setAcked((prev) => new Set(prev).add(id));
    } catch (err) {
      // в предпросмотре отметка не сохраняется — просто ничего не меняем
      console.warn((err as Error).message);
    }
  };

  const step = (n: number) => setAnchor(view === "month" ? shiftMonth(anchor, n) : addDays(anchor, n * (view === "week" ? 7 : 1)));
  const title =
    view === "month"
      ? `${MONTHS[Number(anchor.slice(5, 7)) - 1]} ${anchor.slice(0, 4)}`
      : view === "week"
        ? mondayOf(anchor) === mondayOf(today)
          ? "Эта неделя"
          : `${fmtDay(from)} — ${fmtDay(to)}`
        : dayLong(anchor);
  const isCurrent = view === "month" ? monthStart(anchor) === monthStart(today) : view === "week" ? mondayOf(anchor) === mondayOf(today) : anchor === today;
  const openDay = (d: string) => {
    setAnchor(d);
    setView("day");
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

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="w-full text-2xl font-light sm:mr-2 sm:w-auto sm:min-w-[10rem] text-navy first-letter:uppercase">{title}</h3>
            <button type="button" onClick={() => step(-1)} className="rounded-full border border-navy/15 px-3 py-1.5 text-sm text-navy hover:border-gold" aria-label="Назад">
              ←
            </button>
            <button
              type="button"
              onClick={() => setAnchor(today)}
              disabled={isCurrent}
              className="rounded-full border border-navy/15 px-3 py-1.5 text-sm text-navy hover:border-gold disabled:opacity-50"
            >
              Сегодня
            </button>
            <button type="button" onClick={() => step(1)} className="rounded-full border border-navy/15 px-3 py-1.5 text-sm text-navy hover:border-gold" aria-label="Вперёд">
              →
            </button>
          </div>
          <div className="flex rounded-full border border-navy/15 p-1 text-sm" role="tablist" aria-label="Вид расписания">
            {(
              [
                ["day", "День"],
                ["week", "Неделя"],
                ["month", "Месяц"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className={`rounded-full px-4 py-1.5 font-semibold transition ${view === id ? "bg-gold text-gold-ink" : "text-muted hover:text-navy"}`}
              >
                {label}
              </button>
            ))}
          </div>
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
        ) : view === "month" ? (
          <MonthGrid from={from} to={to} month={anchor.slice(0, 7)} today={today} byDay={byDay} teachers={teachers} onOpenDay={openDay} />
        ) : view === "week" ? (
          <WeekGrid from={from} today={today} byDay={byDay} teachers={teachers} onOpenDay={openDay} />
        ) : (
          <section className="sp-glass rounded-3xl border px-5 py-4">
            {byDay.get(anchor)?.length ? (
              <ScheduleList items={byDay.get(anchor) ?? []} today={today} acked={acked} onAck={onAck} showDate={false} teachers={teachers} />
            ) : (
              <p className="py-6 text-center text-sm text-muted">В этот день занятий нет</p>
            )}
          </section>
        )}
      </div>
    </RequireAuth>
  );
}

/** Месяц: сетка 7 × 5–6, в клетке — до 4 событий цветной точкой со временем, «ещё N» открывает день. */
function MonthGrid({
  from,
  to,
  month,
  today,
  byDay,
  teachers,
  onOpenDay,
}: {
  from: string;
  to: string;
  month: string;
  today: string;
  byDay: Map<string, ScheduleItem[]>;
  teachers: SatTeacher[];
  onOpenDay: (d: string) => void;
}) {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const LIMIT = 4;
  return (
    <div className="sp-glass overflow-hidden rounded-3xl border">
      <div className="grid grid-cols-7 border-b border-navy/10 text-center text-xs uppercase tracking-[0.1em] text-muted">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-2.5">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const inMonth = d.slice(0, 7) === month;
          const weekend = i % 7 >= 5;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onOpenDay(d)}
              aria-label={`${fmtDay(d)}: ${list.length ? `${list.length} событий` : "нет занятий"}`}
              className={`flex min-h-[4.5rem] flex-col gap-1 border-b border-r border-navy/10 px-1 py-1.5 sm:min-h-[7.5rem] sm:px-2 text-left transition hover:bg-gold/[0.06] ${i % 7 === 6 ? "border-r-0" : ""} ${
                d === today ? "bg-sky-500/[0.07]" : weekend ? "bg-navy/[0.02]" : ""
              }`}
            >
              <span className="flex justify-end">
                <span
                  className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm tabular-nums ${
                    d === today ? "bg-sky-500 font-semibold text-white" : inMonth ? "text-navy" : "text-muted/60"
                  }`}
                >
                  {dayNum(d)}
                  {dayNum(d) === 1 ? <span className="ml-1 hidden sm:inline">{MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3).toLowerCase()}</span> : null}
                </span>
              </span>
              {/* на телефоне — только цветные точки, подробности по нажатию на день */}
              {list.length ? (
                <span className="flex flex-wrap justify-center gap-1 sm:hidden">
                  {list.map((it) => (
                    <i key={it.key} className="inline-block h-2 w-2 rounded-full" style={{ background: SAT_COLORS[it.type] }} />
                  ))}
                </span>
              ) : null}
              {list.slice(0, LIMIT).map((it) => {
                const cancelled = it.lesson?.status === "cancelled";
                return (
                  <span key={it.key} title={[shortTitle(it, teachers), itemSub(it)].filter(Boolean).join(" · ")} className={`hidden min-w-0 items-center gap-1.5 text-xs leading-5 sm:flex ${d < today || !inMonth ? "opacity-60" : ""} ${cancelled ? "line-through opacity-50" : ""}`}>
                    <i className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: SAT_COLORS[it.type] }} />
                    <span className="min-w-0 flex-1 truncate text-navy">{shortTitle(it, teachers)}</span>
                    <span className="shrink-0 tabular-nums text-muted">{itemTime(it)}</span>
                  </span>
                );
              })}
              {list.length > LIMIT ? <span className="hidden text-xs font-semibold text-gold sm:block">ещё {list.length - LIMIT}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Неделя: семь колонок, в каждой — карточки событий со временем начала и конца. На телефоне — дни друг под другом. */
function WeekGrid({
  from,
  today,
  byDay,
  teachers,
  onOpenDay,
}: {
  from: string;
  today: string;
  byDay: Map<string, ScheduleItem[]>;
  teachers: SatTeacher[];
  onOpenDay: (d: string) => void;
}) {
  return (
    <div className="grid gap-2 md:grid-cols-7">
      {WEEKDAYS.map((w, i) => {
        const d = addDays(from, i);
        const list = byDay.get(d) ?? [];
        return (
          <section key={d} className={`sp-glass flex min-h-[10rem] flex-col rounded-2xl border px-2.5 py-2 ${d === today ? "border-sky-400/70" : ""} ${d < today ? "opacity-70" : ""}`}>
            <button type="button" onClick={() => onOpenDay(d)} className="mb-2 flex items-baseline justify-between text-left hover:underline">
              <span className="text-xs uppercase tracking-[0.1em] text-muted">{w}</span>
              <span className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm tabular-nums ${d === today ? "bg-sky-500 font-semibold text-white" : "text-navy"}`}>
                {dayNum(d)}
              </span>
            </button>
            <div className="space-y-1.5">
              {list.length ? (
                list.map((it) => {
                  const l = it.lesson;
                  const color = SAT_COLORS[it.type];
                  const time = l ? `${hhmm(l.starts_at)}–${endTimeOf(l)}` : (it.timeLabel ?? "");
                  const sub = itemSub(it);
                  return (
                    <div
                      key={it.key}
                      data-event={it.type}
                      className={`rounded-lg border-l-4 px-2 py-1.5 text-xs ${l?.status === "cancelled" ? "line-through opacity-50" : ""}`}
                      style={{ borderLeftColor: color, background: `${color}14` }}
                      title={shortTitle(it, teachers)}
                    >
                      {time ? <span className="block tabular-nums font-semibold" style={{ color }}>{time}</span> : null}
                      <span className="block leading-snug text-navy">{shortTitle(it, teachers)}</span>
                      {sub ? <span className="block leading-snug text-muted">{sub}</span> : null}
                    </div>
                  );
                })
              ) : (
                <p className="pt-2 text-center text-xs text-muted">—</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function endTimeOf(l: LessonRow): string {
  const [h, m] = hhmm(l.starts_at).split(":").map(Number);
  const t = h * 60 + m + l.duration_min;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
