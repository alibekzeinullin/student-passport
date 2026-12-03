"use client";

import { Input } from "@/components/ui/Field";
import { fmtDue, HW_STATUS_LABELS, meetingHwScore, type HwGrade, type HwTask } from "@/lib/homework";

const fmt = (n: number | null) => (n === null ? "—" : String(n).replace(".0", ""));

/** Встреча: у каждого задания ✗ (не сделал) или 1–5 (сделал, цифра — качество) + срок для перенесённых. */
export function MeetingHomeworkReview({
  tasks,
  grades,
  onGrade,
  carryDue,
  onCarryDue,
}: {
  tasks: HwTask[];
  grades: Record<string, HwGrade>;
  onGrade: (id: string, grade: HwGrade) => void;
  carryDue: string;
  onCarryDue: (v: string) => void;
}) {
  if (!tasks.length) return null;
  const score = meetingHwScore(tasks.map((t) => grades[t.id] ?? null));
  const carried = tasks.filter((t) => grades[t.id] === "x").length;
  return (
    <div className="space-y-2" aria-label="Задания с сайта">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
        Оцените каждое задание: ✗ — не сделал, 1–5 — сделал (качество)
      </p>
      <ul className="space-y-1.5">
        {tasks.map((t) => {
          const cur = grades[t.id] ?? null;
          const attached = t.links.length + t.files.length + (t.answer.trim() ? 1 : 0);
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-navy">{t.assignment.title}</p>
                <p className="text-xs text-muted">
                  ученик: {HW_STATUS_LABELS[t.status].toLowerCase()}
                  {attached ? ` · приложено ${attached}` : ""}
                  {t.due_date ? ` · срок ${fmtDue(t.due_date)}` : ""}
                  {t.carry_count ? ` · перенесено ${t.carry_count}` : ""}
                </p>
              </div>
              <div className="flex gap-1" role="group" aria-label={`Оценка: ${t.assignment.title}`}>
                {(["x", 1, 2, 3, 4, 5] as const).map((g) => {
                  const on = cur === g;
                  const tone =
                    g === "x"
                      ? "border-burgundy/60 bg-burgundy/20 text-[#f3b8c3]"
                      : g <= 2
                        ? "border-gold/60 bg-gold/15 text-gold"
                        : "border-emerald-400/60 bg-emerald-400/15 text-emerald-300";
                  return (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={on}
                      aria-label={`${t.assignment.title}: ${g === "x" ? "не сделал" : `сделал, качество ${g}`}`}
                      onClick={() => onGrade(t.id, on ? null : g)}
                      className={`size-9 rounded-xl border text-sm font-semibold transition ${on ? tone : "border-white/10 text-muted hover:text-navy"}`}
                    >
                      {g === "x" ? "✗" : g}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-navy" aria-label="Оценка домашки">
        Количество <b>{fmt(score.amount)}</b>/5 · Качество <b>{fmt(score.quality)}</b>/5 ·{" "}
        <span className="font-semibold text-gold">Итог {fmt(score.total)}/5</span>
      </p>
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
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
        Что задать к следующей встрече — каждое задание отдельной строкой, ученик увидит их в «Домашке»
      </p>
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
