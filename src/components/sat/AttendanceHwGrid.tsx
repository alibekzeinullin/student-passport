"use client";

/**
 * Посещаемость и домашка группы SAT по дням (вкладка «Attendance & HW» в «Результатах»).
 * У ученика три строки: «Был», «ДЗ Verbal», «ДЗ Math». Колонки — дни занятий.
 * Квадрат «Был» разделён по диагонали (из правого верхнего угла в левый нижний): левая половина — Verbal, правая — Math.
 * Опоздание — жёлтым, внутри минуты (если учитель их указал). Нет занятия этого предмета в этот день — половина серая.
 * Квадрат «ДЗ» стоит в день, когда домашку проверяли (её задали на прошлом занятии того же предмета).
 */

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addDays, lessonSubject, type Attendance, type Homework } from "@/lib/lessons";

type Subject = "verbal" | "math";
type Lesson = { id: string; lesson_date: string; starts_at: string; title: string; topic: string; no_homework: boolean | null };
type Mark = { lesson_id: string; student_id: string; attendance: Attendance | null; homework: Homework | null; comment: string; late_min?: number | null };

const SUBJ: Record<Subject, { label: string; color: string }> = {
  verbal: { label: "Verbal", color: "#4f6bd8" },
  math: { label: "Math", color: "#2a9d8f" },
};
const GREEN = "#8fc25a";
const AMBER = "#f2c46b";
const RED = "#ec8a8a";
const NONE = "#e6e9ee"; // занятия или ДЗ не было
const TODO = "#7c6cf0"; // не отмечено — пульсирует, пока учитель не отметит
const CELL = "relative inline-block h-[22px] w-[34px] overflow-hidden rounded-[5px] align-middle";
// половины квадрата: диагональ из правого верхнего угла в левый нижний
const LEFT_HALF = "polygon(0 0, 100% 0, 0 100%)";
const RIGHT_HALF = "polygon(100% 0, 100% 100%, 0 100%)";
const PULSE_CSS = `
@keyframes ahw-pulse { 0%, 100% { opacity: .18 } 50% { opacity: .85 } }
.ahw-todo { background: ${TODO}; animation: ahw-pulse 1.4s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .ahw-todo { animation: none; opacity: .55 } }`;
const WEEKS = 4;

function dm(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${m}`;
}
function wd(iso: string): string {
  return ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][new Date(`${iso}T12:00:00`).getDay()];
}

type Cell = { lesson: Lesson; hwExpected: boolean };
type Day = { date: string; v?: Cell; m?: Cell };
type Row = { key: string; label: React.ReactNode; cells: React.ReactNode[]; vals: number[] };

export function AttendanceHwGrid({ groupId, roster, today }: { groupId: string; roster: { student_id: string; full_name: string }[]; today: string }) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ lessons: Lesson[]; marks: Mark[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const to = addDays(today, -offset * WEEKS * 7);
  const from = addDays(to, -WEEKS * 7 + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      const supabase = createClient();
      const { data: ls, error: e1 } = await supabase
        .from("lessons")
        .select("id, lesson_date, starts_at, title, topic, no_homework, kind, status")
        .eq("group_id", groupId)
        .gte("lesson_date", addDays(from, -21))
        .lte("lesson_date", to)
        .order("lesson_date")
        .order("starts_at");
      if (e1) {
        if (alive) setError(e1.message);
        return;
      }
      const lessons = ((ls as (Lesson & { kind: string | null; status: string })[]) ?? []).filter(
        (l) => (l.kind ?? "lesson") === "lesson" && l.status !== "cancelled" && l.lesson_date <= today,
      );
      const ids = lessons.filter((l) => l.lesson_date >= from).map((l) => l.id);
      let marks: Mark[] = [];
      if (ids.length) {
        // late_min (минуты опоздания) может ещё не быть в базе — тогда читаем без него
        const base = "lesson_id, student_id, attendance, homework, comment";
        const full = await supabase.from("lesson_marks").select(`${base}, late_min`).in("lesson_id", ids);
        if (!full.error) marks = (full.data as unknown as Mark[]) ?? [];
        else {
          const plain = await supabase.from("lesson_marks").select(base).in("lesson_id", ids);
          if (plain.error && alive) setError(plain.error.message);
          marks = (plain.data as unknown as Mark[]) ?? [];
        }
      }
      // сегодняшнее занятие, которое ещё не началось, не показываем: отмечать там пока нечего
      const hm = new Date().toTimeString().slice(0, 5);
      const marked = new Set(marks.map((m) => m.lesson_id));
      const visible = lessons.filter((l) => l.lesson_date < today || l.starts_at.slice(0, 5) <= hm || marked.has(l.id));
      if (alive) setData({ lessons: visible, marks });
    })();
    return () => {
      alive = false;
    };
  }, [groupId, from, to, today]);

  const model = useMemo(() => {
    if (!data) return null;
    const days = new Map<string, Day>();
    (["verbal", "math"] as Subject[]).forEach((s) => {
      const all = data.lessons.filter((l) => lessonSubject(l.title) === s);
      all.forEach((l, i) => {
        if (l.lesson_date < from) return;
        const d = days.get(l.lesson_date) ?? { date: l.lesson_date };
        const key = s === "verbal" ? "v" : "m";
        if (!d[key]) d[key] = { lesson: l, hwExpected: !!all[i - 1] && !all[i - 1].no_homework };
        days.set(l.lesson_date, d);
      });
    });
    const mark = new Map(data.marks.map((m) => [`${m.lesson_id}:${m.student_id}`, m]));
    return { days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)), mark };
  }, [data, from]);

  const sorted = [...roster].sort((a, b) => a.full_name.localeCompare(b.full_name, "ru"));
  const pct = (vals: number[]) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) : null);
  const attColor = (m: Mark | undefined) => (!m?.attendance ? "#ffffff" : m.attendance === "present" ? GREEN : m.attendance === "late" ? AMBER : RED);
  const attText = (m: Mark | undefined) =>
    !m?.attendance ? "не отмечено" : m.attendance === "present" ? "был" : m.attendance === "late" ? `опоздал${m.late_min ? ` на ${m.late_min} мин` : ""}` : "не был";

  const studentRows = (st: { student_id: string; full_name: string }): Row[] => {
    if (!model) return [];
    const get = (c: Cell | undefined) => (c ? model.mark.get(`${c.lesson.id}:${st.student_id}`) : undefined);
    const att: number[] = [];
    const attCells = model.days.map((d) => {
      const mv = get(d.v);
      const mm = get(d.m);
      if (d.v && mv?.attendance) att.push(mv.attendance === "absent" ? 0 : 1);
      if (d.m && mm?.attendance) att.push(mm.attendance === "absent" ? 0 : 1);
      const left = d.v ? attColor(mv) : NONE;
      const right = d.m ? attColor(mm) : NONE;
      const unmarked = (d.v && !mv?.attendance) || (d.m && !mm?.attendance);
      const tip = [
        `${dm(d.date)}, ${wd(d.date)}`,
        d.v ? `Verbal: ${attText(mv)}` : "Verbal: занятия не было",
        d.m ? `Math: ${attText(mm)}` : "Math: занятия не было",
        mv?.comment ? `Verbal — «${mv.comment}»` : "",
        mm?.comment ? `Math — «${mm.comment}»` : "",
      ]
        .filter(Boolean)
        .join("\n");
      return (
        <td key={d.date} className="px-0.5 py-[3px] text-center">
          <span
            className={CELL}
            style={{
              background: left === right ? left : `linear-gradient(to bottom right, ${left} 50%, ${right} 50%)`,
              border: unmarked ? `1px dashed ${TODO}` : "none",
            }}
            title={tip}
            aria-label={tip}
          >
            {d.v && !mv?.attendance ? <i className="ahw-todo absolute inset-0" style={{ clipPath: LEFT_HALF }} /> : null}
            {d.m && !mm?.attendance ? <i className="ahw-todo absolute inset-0" style={{ clipPath: RIGHT_HALF }} /> : null}
            {mv?.attendance === "late" && mv.late_min ? (
              <span className="absolute left-[3px] top-[1px] text-[10px] font-bold leading-none text-[#6b4e14]">{mv.late_min}</span>
            ) : null}
            {mm?.attendance === "late" && mm.late_min ? (
              <span className="absolute bottom-[1px] right-[3px] text-[10px] font-bold leading-none text-[#6b4e14]">{mm.late_min}</span>
            ) : null}
          </span>
        </td>
      );
    });
    const rows: Row[] = [{ key: "att", label: "Был", cells: attCells, vals: att }];

    (["verbal", "math"] as Subject[]).forEach((s) => {
      const vals: number[] = [];
      const cells = model.days.map((d) => {
        const c = s === "verbal" ? d.v : d.m;
        const m = get(c);
        let bg = NONE;
        let todo = false;
        let tip = `${SUBJ[s].label} · ${dm(d.date)}${c?.lesson.topic ? ` · ${c.lesson.topic}` : ""}\n`;
        if (!c) tip += "занятия не было";
        else if (m?.homework) {
          bg = m.homework === "done" ? GREEN : m.homework === "partial" ? AMBER : RED;
          vals.push(m.homework === "done" ? 1 : m.homework === "partial" ? 0.5 : 0);
          tip += m.homework === "done" ? "ДЗ сделал" : m.homework === "partial" ? "ДЗ частично" : "ДЗ не сделал";
        } else if (!c.hwExpected) tip += "ДЗ не было";
        else if (m?.attendance === "absent") {
          // не пришёл — ДЗ не сдал; в процент не идёт, как и в колонке HW общей таблицы
          bg = RED;
          tip += "не был на занятии, ДЗ не сдал";
        } else {
          todo = true;
          tip += "ДЗ не отмечено";
        }
        return (
          <td key={d.date} className="px-0.5 py-[3px] text-center">
            <span className={CELL} style={todo ? { background: "#ffffff", border: `1px dashed ${TODO}` } : { background: bg }} title={tip} aria-label={tip}>
              {todo ? <i className="ahw-todo absolute inset-0" /> : null}
            </span>
          </td>
        );
      });
      rows.push({
        key: s,
        label: (
          <>
            ДЗ <span style={{ color: SUBJ[s].color }}>{SUBJ[s].label}</span>
          </>
        ),
        cells,
        vals,
      });
    });
    return rows;
  };

  return (
    <div className="space-y-3">
      <style>{PULSE_CSS}</style>
      <div className="flex flex-wrap items-center justify-end gap-2 text-sm text-navy">
        <button type="button" className="rounded-full border border-navy/15 px-3 py-1 hover:border-navy/40" onClick={() => setOffset((o) => o + 1)}>
          ← раньше
        </button>
        <span className="tabular-nums text-muted">
          {dm(from)} – {dm(to)}
        </span>
        <button
          type="button"
          className="rounded-full border border-navy/15 px-3 py-1 hover:border-navy/40 disabled:opacity-40"
          disabled={offset === 0}
          onClick={() => setOffset((o) => Math.max(0, o - 1))}
        >
          позже →
        </button>
      </div>

      {error ? <p className="text-sm text-burgundy">Не удалось загрузить: {error}</p> : null}
      {!model ? (
        <p className="text-sm text-muted">Загрузка…</p>
      ) : !model.days.length ? (
        <p className="text-sm text-muted">Занятий за этот период нет.</p>
      ) : (
        <div className="sp-glass overflow-x-auto rounded-3xl border px-4 py-3">
          <table className="text-sm" style={{ borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th className="w-44" />
                <th className="w-24" />
                {model.days.map((d) => (
                  <th key={d.date} className="w-10 px-0.5 pb-1 text-center align-bottom font-normal">
                    <span className="block text-[10px] text-muted">{wd(d.date)}</span>
                    <span className="block text-[11px] font-semibold tabular-nums text-navy">{dm(d.date)}</span>
                  </th>
                ))}
                <th className="w-14 pb-1 pl-2 text-right align-bottom text-[11px] font-normal text-muted">%</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((st) =>
                studentRows(st).map((r, i) => (
                  <tr key={`${st.student_id}-${r.key}`} className={i === 0 ? "border-t border-navy/10" : ""}>
                    {i === 0 ? (
                      <td rowSpan={3} className="py-1.5 pr-3 align-middle font-medium text-navy">
                        {st.full_name}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap pr-2 text-[11px] text-muted">{r.label}</td>
                    {r.cells}
                    <td className="pl-2 text-right text-xs font-semibold tabular-nums">
                      {(() => {
                        const v = pct(r.vals);
                        if (v === null) return <span className="font-normal text-muted">—</span>;
                        return <span className={v < 80 ? "text-burgundy" : "text-navy"}>{v}%</span>;
                      })()}
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-[14px] w-[18px] rounded-[3px]" style={{ background: `linear-gradient(to bottom right, ${GREEN} 50%, ${RED} 50%)` }} />
              «Был»: слева Verbal, справа Math
            </span>
            {[
              [GREEN, "был / ДЗ сделал"],
              [AMBER, "опоздал (цифра — минуты) / частично"],
              [RED, "не был / ДЗ не сделал"],
              [NONE, "занятия или ДЗ в этот день не было"],
            ].map(([c, t]) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <i className="inline-block h-[14px] w-[18px] rounded-[3px]" style={{ background: c }} /> {t}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <i className="relative inline-block h-[14px] w-[18px] overflow-hidden rounded-[3px]" style={{ border: `1px dashed ${TODO}` }}>
                <i className="ahw-todo absolute inset-0" />
              </i>
              учитель ещё не отметил (мигает)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
