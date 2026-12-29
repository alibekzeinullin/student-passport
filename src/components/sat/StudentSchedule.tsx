"use client";

import { useState } from "react";
import { addDays, fmtDay, hhmm, lessonSubject, type LessonRow } from "@/lib/lessons";
import { lessonEventType, SAT_COLORS, SAT_EVENT_LABELS, type SatEventType } from "@/lib/sat-colors";
import type { SatTeacher } from "@/lib/sat-feedback";
import type { MyExtraLesson } from "@/lib/extra";
import type { MyTest } from "@/lib/tests";

/** Событие в расписании ученика: занятие группы или тест на сайте. */
export interface ScheduleItem {
  key: string;
  date: string;
  time: string | null;
  type: SatEventType;
  /** занятие из расписания группы (у тестов его нет) */
  lesson?: LessonRow;
  title?: string;
  sub?: string;
  /** время для пунктов не из расписания группы (доп. занятие) */
  timeLabel?: string;
}

export function endTime(start: string, minutes: number): string {
  const [h, m] = hhmm(start).split(":").map(Number);
  const t = h * 60 + m + minutes;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Учитель занятия: кто ведёт его по расписанию, иначе учитель этого предмета в группе */
export function lessonTeacher(l: LessonRow, teachers: SatTeacher[]): string {
  if (l.kind && l.kind !== "lesson") return "";
  const own = l.teacher_id ? teachers.find((t) => t.user_id === l.teacher_id) : undefined;
  if (own?.full_name) return own.full_name;
  const subject = lessonSubject(l.title ?? "");
  const bySubject = subject ? teachers.filter((t) => t.group_id === l.group_id && t.subject === subject) : [];
  return bySubject.length === 1 ? bySubject[0].full_name : "";
}

/**
 * Ближайшие дни для кабинета: сегодня (если ещё остались занятия) и следующий день с занятиями;
 * если сегодня занятий уже нет — два ближайших дня с занятиями.
 */
export function nextDaysItems(items: ScheduleItem[], today: string, nowHm: string): ScheduleItem[] {
  const ends = (it: ScheduleItem) => (it.lesson ? endTime(it.lesson.starts_at, it.lesson.duration_min) : it.type === "extra" && it.time ? endTime(it.time, 60) : "99:99");
  const left = items.filter((it) => it.date > today || (it.date === today && ends(it) > nowHm));
  // дни выбираем по занятиям (и доп. занятиям); тесты на сайте показываем, только если попали в эти дни
  const days = Array.from(new Set(left.filter((it) => it.lesson || it.type === "extra").map((it) => it.date))).sort().slice(0, 2);
  return left.filter((it) => days.includes(it.date));
}

/** Всё в одном списке: занятия (Math/Verbal), office hours, инфосессии, моки, практисы и тесты на сайте. */
/** Доп. занятия ученика → пункты расписания (время по Алматы, длительность ~1 час) */
export function extraItems(extras: MyExtraLesson[]): ScheduleItem[] {
  return extras.map((x) => {
    const d = new Date(x.scheduled_at);
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Almaty", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const time = `${get("hour").replace("24", "00")}:${get("minute")}`;
    return {
      key: `extra-${x.id}`,
      date: `${get("year")}-${get("month")}-${get("day")}`,
      time,
      timeLabel: `${time}–${endTime(time, 60)}`,
      type: "extra" as SatEventType,
      title: ["Доп. занятие", x.curator_name].filter(Boolean).join(" · "),
      sub: x.status === "done" ? "проведено" : "лично для вас",
    };
  });
}

export function buildScheduleItems(lessons: LessonRow[], tests: MyTest[], today: string, until: string, extras: MyExtraLesson[] = []): ScheduleItem[] {
  const lessonItems: ScheduleItem[] = lessons
    .filter((l) => l.lesson_date <= until)
    .map((l) => ({ key: l.id, date: l.lesson_date, time: l.starts_at, type: lessonEventType(l), lesson: l }));
  const testItems: ScheduleItem[] = [];
  for (const t of tests.filter((t) => !t.finished_at && t.opens_at.slice(0, 10) <= until && (!t.closes_at || t.closes_at.slice(0, 10) >= today))) {
    const opened = t.opens_at.slice(0, 10) < today;
    const date = opened ? today : t.opens_at.slice(0, 10);
    const type = (t.kind === "practice" ? "practice" : t.kind === "partial_mock" ? "partial" : "mock") as SatEventType;
    // в этот день уже стоит практис (мок) из расписания — не дублируем: пишем название теста в само занятие
    const same = lessonItems.find((x) => x.date === date && x.type === type && x.lesson && x.lesson.status !== "cancelled");
    if (same?.lesson) {
      const base = same.lesson.title?.trim() || SAT_EVENT_LABELS[type];
      same.lesson = { ...same.lesson, title: base.includes(t.title) ? base : `${base} · ${t.title}` };
      continue;
    }
    testItems.push({
      key: `test-${t.assignment_id}`,
      date,
      time: null,
      type,
      title: t.title,
      sub: opened ? `тест открыт${t.closes_at ? ` до ${fmtDay(t.closes_at.slice(0, 10))}` : ""}` : "тест на сайте",
    });
  }
  return [...extraItems(extras).filter((x) => x.date <= until), ...lessonItems, ...testItems].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99"),
  );
}

export function ScheduleLegend({ items }: { items: ScheduleItem[] }) {
  const types = Array.from(new Set(items.map((x) => x.type)));
  if (!types.length) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Цвета">
      {types.map((t) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SAT_COLORS[t] }} /> {SAT_EVENT_LABELS[t]}
        </span>
      ))}
    </div>
  );
}

/** Список событий. compact — одна строка на событие (для кабинета), иначе — с подробностями. */
export function ScheduleList({
  items,
  today,
  acked,
  onAck,
  compact = false,
  showDate = true,
  teachers = [],
}: {
  items: ScheduleItem[];
  today: string;
  acked: Set<string>;
  onAck: (lessonId: string) => Promise<void>;
  compact?: boolean;
  showDate?: boolean;
  /** учителя группы — подписывать занятия «Math · Ануар ұстаз» */
  teachers?: SatTeacher[];
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const tomorrow = addDays(today, 1);
  return (
    <ul className={compact ? "space-y-1.5" : "space-y-2"}>
      {items.map((it) => {
        const l = it.lesson;
        const color = SAT_COLORS[it.type];
        const oh = l?.kind === "office_hours";
        const cancelled = l?.status === "cancelled";
        const personal = oh && Boolean(l?.student_ids?.length);
        const read = l ? acked.has(l.id) : false;
        const title = l
          ? oh
            ? `Office hours${l.title && l.title !== "Office hours" ? ` · ${l.title}` : ""}`
            : l.kind === "info_session" || l.kind === "mock"
              ? `${SAT_EVENT_LABELS[it.type]}${l.title ? ` · ${l.title}` : ""}`
              : [l.title || SAT_EVENT_LABELS[it.type] || "Занятие", lessonTeacher(l, teachers)].filter(Boolean).join(" · ")
          : (it.title ?? "");
        const day = it.date === today ? "Сегодня" : it.date === tomorrow ? "Завтра" : fmtDay(it.date);
        const time = l ? `${hhmm(l.starts_at)}–${endTime(l.starts_at, l.duration_min)}` : (it.timeLabel ?? SAT_EVENT_LABELS[it.type]);
        const sub = l
          ? [cancelled ? "отменено" : "", l.moved_from && !cancelled ? `перенесено с ${l.moved_from}` : "", l.topic, personal && !cancelled ? "лично для вас" : ""].filter(Boolean).join(" · ")
          : (it.sub ?? "");
        return (
          <li
            key={it.key}
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-l-4 px-3 ${compact ? "py-1.5" : "py-2"} ${cancelled ? "opacity-50" : ""}`}
            style={{ borderLeftColor: color, background: `${color}12` }}
          >
            <span className={`shrink-0 text-sm ${showDate ? "w-[6.5rem]" : "w-24"}`}>
              {showDate ? (
                <span className="block text-xs font-semibold" style={{ color }}>
                  {day}
                </span>
              ) : null}
              <span className="block tabular-nums text-navy">{time}</span>
            </span>
            <span className="min-w-[9rem] flex-1 text-sm">
              <span className={`block text-navy sm:truncate ${cancelled ? "line-through" : ""}`}>{title}</span>
              {sub ? <span className="block text-xs text-muted sm:truncate">{sub}</span> : null}
            </span>
            {l && oh && !cancelled ? (
              read ? (
                <span className="ml-auto shrink-0 text-xs text-emerald-600">✓ прочитано</span>
              ) : (
                <button
                  type="button"
                  disabled={busy === l.id}
                  onClick={async () => {
                    setBusy(l.id);
                    try {
                      await onAck(l.id);
                    } finally {
                      setBusy(null);
                    }
                  }}
                  className="ml-auto shrink-0 rounded-full bg-violet-600 px-3 py-1 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
                >
                  {busy === l.id ? "…" : "Прочитал(а)"}
                </button>
              )
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
