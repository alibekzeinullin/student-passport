"use client";

import { Input } from "@/components/ui/Field";
import { fmtDue, HW_STATUS_LABELS, type HwMark, type HwTask } from "@/lib/homework";

const MARKS: { mark: HwMark; label: string; on: string }[] = [
  { mark: "done", label: "✓", on: "border-emerald-400/60 bg-emerald-400/15 text-emerald-300" },
  { mark: "partial", label: "½", on: "border-gold/60 bg-gold/15 text-gold" },
  { mark: "not_done", label: "✗", on: "border-burgundy/60 bg-burgundy/20 text-[#f3b8c3]" },
];

/** Оценка «выполнение» 0–10 по отметкам (как в базе): ✓ = 10, ½ = 5, ✗ = 0. */
export function completionScore(marks: (HwMark | null)[]): number | null {
  const m = marks.filter((x): x is HwMark => x !== null);
  if (!m.length) return null;
  return Math.round((m.reduce((s, x) => s + (x === "done" ? 10 : x === "partial" ? 5 : 0), 0) / m.length) * 10) / 10;
}

/** Встреча: ✓ / ½ / ✗ по заданиям с сайта + срок для перенесённых. */
export function MeetingHomeworkReview({
  tasks,
  marks,
  onMark,
  carryDue,
  onCarryDue,
}: {
  tasks: HwTask[];
  marks: Record<string, HwMark | null>;
  onMark: (id: string, mark: HwMark | null) => void;
  carryDue: string;
  onCarryDue: (v: string) => void;
}) {
  if (!tasks.length) return null;
  const score = completionScore(tasks.map((t) => marks[t.id] ?? null));
  const carried = tasks.filter((t) => marks[t.id] === "partial" || marks[t.id] === "not_done").length;
  return (
    <div className="space-y-2" aria-label="Задания с сайта">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Сделал ли ученик? Нажмите ✓ сделал · ½ частично · ✗ не сделал</p>
        <p className="text-sm font-semibold text-navy">Выполнение: {score === null ? "—" : `${String(score).replace(".0", "")}/10`}</p>
      </div>
      <ul className="space-y-1.5">
        {tasks.map((t) => {
          const cur = marks[t.id] ?? null;
          const attached = t.links.length + t.files.length + (t.answer.trim() ? 1 : 0);
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-navy">{t.assignment.title}</p>
                <p className="text-xs text-muted">
                  ученик: {HW_STATUS_LABELS[t.status].toLowerCase()}
                  {attached ? ` · приложено ${attached}` : ""}
                  {t.student_note.trim() ? " · есть вопрос" : ""}
                  {t.due_date ? ` · срок ${fmtDue(t.due_date)}` : ""}
                  {t.carry_count ? ` · перенесено ${t.carry_count}` : ""}
                </p>
              </div>
              <div className="flex gap-1" role="group" aria-label={`Выполнение: ${t.assignment.title}`}>
                {MARKS.map((m) => (
                  <button
                    key={m.mark}
                    type="button"
                    aria-pressed={cur === m.mark}
                    aria-label={`${t.assignment.title}: ${m.mark === "done" ? "сделано" : m.mark === "partial" ? "частично" : "не сделано"}`}
                    onClick={() => onMark(t.id, cur === m.mark ? null : m.mark)}
                    className={`size-9 rounded-xl border text-base font-semibold transition ${cur === m.mark ? m.on : "border-white/10 text-muted hover:text-navy"}`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {carried ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Несделанное ({carried}) перенести до</span>
          <Input type="date" value={carryDue} onChange={(e) => onCarryDue(e.target.value)} className="!w-auto" aria-label="Перенести до" />
        </div>
      ) : null}
    </div>
  );
}

/** Встреча: новые задания ученику (по одному в строке) — появятся у него в «Домашке». */
export function MeetingNewTasks({
  titles,
  onTitles,
  due,
  onDue,
}: {
  titles: string[];
  onTitles: (v: string[]) => void;
  due: string;
  onDue: (v: string) => void;
}) {
  const rows = titles.length ? titles : [""];
  return (
    <div className="space-y-2" aria-label="Новые задания">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Что задать к следующей встрече — каждое задание отдельной строкой, ученик увидит их в «Домашке»</p>
      {rows.map((t, i) => (
        <Input
          key={i}
          value={t}
          onChange={(e) => {
            const next = [...rows];
            next[i] = e.target.value;
            onTitles(next);
          }}
          placeholder={i === 0 ? "Например: дописать эссе №3" : "Ещё задание"}
          aria-label={`Новое задание ${i + 1}`}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" onClick={() => onTitles([...rows, ""])} className="text-gold hover:underline">
          + ещё задание
        </button>
        <span className="text-muted">срок</span>
        <Input type="date" value={due} onChange={(e) => onDue(e.target.value)} className="!w-auto" aria-label="Срок новых заданий" />
      </div>
    </div>
  );
}
