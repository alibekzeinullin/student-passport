"use client";

/**
 * Посещаемость и домашка группы SAT по дням (вкладка «Attendance & HW» в «Результатах»).
 * У ученика три строки: «Attendance», «HW Verbal», «HW Math». Колонки — дни занятий.
 * Квадрат «Attendance» разделён по диагонали (из правого верхнего угла в левый нижний): левая половина — Verbal, правая — Math.
 * Опоздание — жёлтым, внутри минуты (если учитель их указал). Нет занятия этого предмета в этот день — половина серая.
 * Занятие без предмета (практис) — отдельная колонка с цельным квадратом.
 * Отметки ищем по ученику, дате и предмету: у переведённого из другой группы видны и отметки прежней группы.
 * Квадрат «HW» стоит в день, когда домашку проверяли (её задали на прошлом занятии того же предмета).
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addDays, lessonSubject, type Attendance, type Homework } from "@/lib/lessons";

type Subject = "verbal" | "math";
type Lesson = { id: string; lesson_date: string; starts_at: string; title: string; topic: string; no_homework: boolean | null };
type Mark = { group_id: string; lesson_date: string; title: string; student_id: string; attendance: Attendance | null; homework: Homework | null; comment: string; late_min?: number | null };

const SUBJ: Record<Subject, { label: string; color: string }> = {
  verbal: { label: "Verbal", color: "#4f6bd8" },
  math: { label: "Math", color: "#2a9d8f" },
};
const GREEN = "#8fc25a";
const AMBER = "#f2c46b";
const RED = "#ec8a8a";
const NONE = "#cdd3dc"; // занятия или HW не было
const TODO = "1.5px dashed #8a94a6"; // не отмечено — белая клетка с пунктиром
// половины квадрата: диагональ из правого верхнего угла в левый нижний
const LEFT_HALF = "polygon(0 0, 100% 0, 0 100%)";
const RIGHT_HALF = "polygon(100% 0, 100% 100%, 0 100%)";
const CELL = "relative inline-block h-[22px] w-[34px] overflow-hidden rounded-[5px] align-middle";
const LOW_PCT = 80; // ниже — процент на почти прозрачной красной плашке, остальные без фона
const WEEKS = 4;

function dm(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${m}`;
}
function wd(iso: string): string {
  return ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][new Date(`${iso}T12:00:00`).getDay()];
}

type Cell = { lesson: Lesson; hwExpected: boolean };
type Day = { key: string; date: string; v?: Cell; m?: Cell; o?: Cell };
type Student = { student_id: string; full_name: string; starts_on: string };

const markKey = (studentId: string, date: string, title: string) => `${studentId}:${date}:${lessonSubject(title) ?? "other"}`;
type Row = { key: string; label: React.ReactNode; cells: React.ReactNode[]; vals: number[] };

function NotYet({ date }: { date: string }) {
  const tip = `${dm(date)}: ещё не был в группе`;
  return (
    <td className="px-0.5 py-[3px] text-center text-xs text-muted" title={tip} aria-label={tip}>
      ·
    </td>
  );
}

export function AttendanceHwGrid({ groupId, roster, today }: { groupId: string; roster: Student[]; today: string }) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ lessons: Lesson[]; marks: Mark[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const to = addDays(today, -offset * WEEKS * 7);
  const from = addDays(to, -WEEKS * 7 + 1);

  const studentIds = roster.map((r) => r.student_id).sort().join(",");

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
      type Raw = Omit<Mark, "group_id" | "lesson_date" | "title"> & { lessons: { group_id: string; lesson_date: string; title: string } };
      let marks: Mark[] = [];
      if (studentIds) {
        const r = await supabase
          .from("lesson_marks")
          .select("student_id, attendance, homework, comment, late_min, lessons!inner(group_id, lesson_date, title, kind, status)")
          .in("student_id", studentIds.split(","))
          .eq("lessons.kind", "lesson")
          .neq("lessons.status", "cancelled")
          .gte("lessons.lesson_date", from)
          .lte("lessons.lesson_date", to);
        if (r.error && alive) setError(r.error.message);
        marks = ((r.data as unknown as Raw[]) ?? []).map(({ lessons: l, ...m }) => ({ ...m, group_id: l.group_id, lesson_date: l.lesson_date, title: l.title }));
      }
      // сегодняшнее занятие, которое ещё не началось, не показываем: отмечать там пока нечего
      const hm = new Date().toTimeString().slice(0, 5);
      const marked = new Set(marks.filter((m) => m.group_id === groupId).map((m) => `${m.lesson_date}:${m.title}`));
      const visible = lessons.filter((l) => l.lesson_date < today || l.starts_at.slice(0, 5) <= hm || marked.has(`${l.lesson_date}:${l.title}`));
      if (alive) setData({ lessons: visible, marks });
    })();
    return () => {
      alive = false;
    };
  }, [groupId, studentIds, from, to, today]);

  const model = useMemo(() => {
    if (!data) return null;
    const days = new Map<string, Day>();
    (["verbal", "math"] as Subject[]).forEach((s) => {
      const all = data.lessons.filter((l) => lessonSubject(l.title) === s);
      all.forEach((l, i) => {
        if (l.lesson_date < from) return;
        const d = days.get(l.lesson_date) ?? { key: l.lesson_date, date: l.lesson_date };
        const key = s === "verbal" ? "v" : "m";
        if (!d[key]) d[key] = { lesson: l, hwExpected: !!all[i - 1] && !all[i - 1].no_homework };
        days.set(l.lesson_date, d);
      });
    });
    data.lessons.forEach((l) => {
      if (l.lesson_date < from || lessonSubject(l.title)) return;
      days.set(l.id, { key: `${l.lesson_date}~${l.starts_at}`, date: l.lesson_date, o: { lesson: l, hwExpected: false } });
    });
    const mark = new Map<string, Mark>();
    // отметка этой группы важнее отметки прежней
    [...data.marks]
      .sort((x, y) => Number(x.group_id === groupId) - Number(y.group_id === groupId))
      .forEach((m) => mark.set(markKey(m.student_id, m.lesson_date, m.title), m));
    return { days: [...days.values()].sort((x, y) => x.key.localeCompare(y.key)), mark };
  }, [data, from, groupId]);

  // нажатие на клетку открывает занятие в «Расписании» — там ставят отметки
  const lessonLink = (c: Cell | undefined, tip: string, half?: string) =>
    c ? (
      <Link
        href={`/admin/lessons?lesson=${c.lesson.id}&date=${c.lesson.lesson_date}&from=${groupId}`}
        title={`${tip}\nНажмите — открыть занятие ${c.lesson.title}`}
        aria-label={`Открыть занятие: ${c.lesson.title || "занятие"}, ${dm(c.lesson.lesson_date)}`}
        className="absolute inset-0 transition hover:bg-black/15"
        style={half ? { clipPath: half } : undefined}
      />
    ) : null;

  const sorted = [...roster].sort((a, b) => a.full_name.localeCompare(b.full_name, "ru"));
  const pct = (vals: number[]) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) : null);
  const attColor = (m: Mark | undefined) => (!m?.attendance ? "#ffffff" : m.attendance === "present" ? GREEN : m.attendance === "late" ? AMBER : RED);
  const attText = (m: Mark | undefined) =>
    !m?.attendance ? "не отмечено" : m.attendance === "present" ? "был" : m.attendance === "late" ? `опоздал${m.late_min ? ` на ${m.late_min} мин` : ""}` : "не был";

  const studentRows = (st: Student): Row[] => {
    if (!model) return [];
    const get = (c: Cell | undefined) => (c ? model.mark.get(markKey(st.student_id, c.lesson.lesson_date, c.lesson.title)) : undefined);
    const att: number[] = [];
    const attCells = model.days.map((d) => {
      const mv = get(d.v ?? d.o);
      const mm = get(d.m ?? d.o);
      if (d.date < st.starts_on && !mv && !mm) return <NotYet key={d.key} date={d.date} />;
      if (d.o) {
        if (mv?.attendance) att.push(mv.attendance === "absent" ? 0 : 1);
        const tip = [`${dm(d.date)}, ${wd(d.date)}`, `${d.o.lesson.title || "Занятие"}: ${attText(mv)}`, mv?.comment ? `«${mv.comment}»` : ""].filter(Boolean).join("\n");
        return (
          <td key={d.key} className="px-0.5 py-[3px] text-center">
            <span className={CELL} style={{ background: attColor(mv), border: mv?.attendance ? "none" : TODO }} title={tip} aria-label={tip}>
              {mv?.attendance === "late" && mv.late_min ? <span className="text-[10px] font-bold leading-[22px] text-[#6b4e14]">{mv.late_min}</span> : null}
              {lessonLink(d.o, tip)}
            </span>
          </td>
        );
      }
      if (d.v && mv?.attendance) att.push(mv.attendance === "absent" ? 0 : 1);
      if (d.m && mm?.attendance) att.push(mm.attendance === "absent" ? 0 : 1);
      const joined = d.date >= st.starts_on; // до прихода в группу «не отмечено» не показываем
      const left = d.v && (joined || mv) ? attColor(mv) : NONE;
      const right = d.m && (joined || mm) ? attColor(mm) : NONE;
      const unmarked = joined && ((d.v && !mv?.attendance) || (d.m && !mm?.attendance));
      const tip = [
        `${dm(d.date)}, ${wd(d.date)}`,
        d.v && !joined && !mv ? "Verbal: ещё не был в группе" : d.v ? `Verbal: ${attText(mv)}` : "Verbal: занятия не было",
        d.m && !joined && !mm ? "Math: ещё не был в группе" : d.m ? `Math: ${attText(mm)}` : "Math: занятия не было",
        mv?.comment ? `Verbal — «${mv.comment}»` : "",
        mm?.comment ? `Math — «${mm.comment}»` : "",
      ]
        .filter(Boolean)
        .join("\n");
      return (
        <td key={d.key} className="px-0.5 py-[3px] text-center">
          <span
            className={CELL}
            style={{
              background: left === right ? left : `linear-gradient(to bottom right, ${left} 50%, ${right} 50%)`,
              border: unmarked ? TODO : "none",
            }}
            title={tip}
            aria-label={tip}
          >
            {mv?.attendance === "late" && mv.late_min ? (
              <span className="absolute left-[3px] top-[1px] text-[10px] font-bold leading-none text-[#6b4e14]">{mv.late_min}</span>
            ) : null}
            {mm?.attendance === "late" && mm.late_min ? (
              <span className="absolute bottom-[1px] right-[3px] text-[10px] font-bold leading-none text-[#6b4e14]">{mm.late_min}</span>
            ) : null}
            {lessonLink(d.v, tip, d.m ? LEFT_HALF : undefined)}
            {lessonLink(d.m, tip, d.v ? RIGHT_HALF : undefined)}
          </span>
        </td>
      );
    });
    const rows: Row[] = [{ key: "att", label: "Attendance", cells: attCells, vals: att }];

    (["verbal", "math"] as Subject[]).forEach((s) => {
      const vals: number[] = [];
      const cells = model.days.map((d) => {
        const c = s === "verbal" ? d.v : d.m;
        const m = get(c);
        if (d.date < st.starts_on && !m) return <NotYet key={d.key} date={d.date} />;
        let bg = NONE;
        let todo = false;
        let tip = `${SUBJ[s].label} · ${dm(d.date)}${c?.lesson.topic ? ` · ${c.lesson.topic}` : ""}\n`;
        if (!c) tip += "занятия не было";
        else if (m?.homework) {
          bg = m.homework === "done" ? GREEN : m.homework === "partial" ? AMBER : RED;
          vals.push(m.homework === "done" ? 1 : m.homework === "partial" ? 0.5 : 0);
          tip += m.homework === "done" ? "HW сделал" : m.homework === "partial" ? "HW частично" : "HW не сделал";
        } else if (!c.hwExpected) tip += "HW не было";
        else if (m?.attendance === "absent") {
          // не пришёл — HW не сдал; в процент не идёт, как и в колонке HW общей таблицы
          bg = RED;
          tip += "не был на занятии, HW не сдал";
        } else {
          todo = true;
          tip += "HW не отмечено";
        }
        return (
          <td key={d.key} className="px-0.5 py-[3px] text-center">
            <span className={CELL} style={todo ? { background: "#ffffff", border: TODO } : { background: bg }} title={tip} aria-label={tip}>
              {lessonLink(c, tip)}
            </span>
          </td>
        );
      });
      rows.push({
        key: s,
        label: (
          <>
            HW <span style={{ color: SUBJ[s].color }}>{SUBJ[s].label}</span>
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
        <div className="sp-glass overflow-x-auto rounded-3xl border px-2 py-3 sm:px-4">
          <table className="text-sm" style={{ borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th className="sticky left-0 z-10 w-20 min-w-[5rem] bg-[var(--card)] sm:static sm:w-44" />
                <th className="w-24" />
                {model.days.map((d) => (
                  <th key={d.key} className="w-10 px-0.5 pb-1 text-center align-bottom font-normal">
                    <span className="block text-[10px] text-muted" title={d.o?.lesson.title}>
                      {d.o ? (/практис|practice/i.test(d.o.lesson.title) ? "практ." : "занятие") : wd(d.date)}
                    </span>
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
                      <td rowSpan={3} className="sticky left-0 z-10 bg-[var(--card)] py-1.5 pr-2 align-middle text-xs font-medium leading-4 text-navy sm:static sm:bg-transparent sm:pr-3 sm:text-sm sm:leading-5">
                        {st.full_name}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap pr-2 text-[11px] text-muted">{r.label}</td>
                    {r.cells}
                    <td className="pl-2 text-right text-xs font-semibold tabular-nums">
                      {(() => {
                        const v = pct(r.vals);
                        if (v === null) return <span className="font-normal text-muted">—</span>;
                        return (
                          <span className="inline-block h-[22px] w-[48px] rounded-[5px] text-center leading-[22px] text-[#1f2937]" style={v < LOW_PCT ? { background: "rgba(236,138,138,0.28)" } : undefined}>
                            {v}%
                          </span>
                        );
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
              Attendance: слева Verbal, справа Math; практис — цельный
            </span>
            {[
              [GREEN, "был / HW сделал"],
              [AMBER, "опоздал (цифра — минуты) / частично"],
              [RED, "не был / HW не сделал"],
              [NONE, "занятия или HW в этот день не было"],
            ].map(([c, t]) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <i className="inline-block h-[14px] w-[18px] rounded-[3px]" style={{ background: c }} /> {t}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-[14px] w-[18px] rounded-[3px] bg-white" style={{ border: TODO }} /> учитель ещё не отметил
            </span>
            <span>· нажмите на клетку — откроется занятие, там ставят отметки</span>
          </div>
        </div>
      )}
    </div>
  );
}
