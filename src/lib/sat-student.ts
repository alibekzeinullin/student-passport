"use client";

import { createClient } from "@/lib/supabase/client";
import { LESSON_COLUMNS, type LessonRow } from "@/lib/lessons";
import { mockSortKey, type MockRow, type MockResultRow, type ResultsData } from "@/lib/results";

/** Данные кабинета SAT ученика сверх занятий и результатов: офиц. экзамены, место по моку, отметки, домашка. */

export interface OfficialResult {
  id: string;
  student_id: string;
  exam_date: string;
  verbal: number;
  math: number;
  total: number;
}

export interface MockRank {
  mock_title: string;
  mock_date: string;
  place: number;
  total_students: number;
  score: number | null;
}

export interface MyMark {
  lesson_id: string;
  attendance: "present" | "late" | "absent" | null;
  homework: "done" | "partial" | "none" | null;
  lesson_date: string;
}

function missing(msg: string): boolean {
  return /does not exist|schema cache|could not find|PGRST20/i.test(msg);
}

export async function loadOfficial(studentId: string): Promise<OfficialResult[]> {
  const { data, error } = await createClient()
    .from("sat_official_results")
    .select("id, student_id, exam_date, verbal, math, total")
    .eq("student_id", studentId)
    .order("exam_date");
  if (error) {
    if (missing(error.message)) return [];
    throw error;
  }
  return (data as OfficialResult[]) ?? [];
}

export async function addOfficial(studentId: string, input: { date: string; verbal: number; math: number }) {
  const bad = (v: number) => !Number.isFinite(v) || v < 200 || v > 800 || v % 10 !== 0;
  if (bad(input.verbal) || bad(input.math)) throw new Error("Баллы раздела — от 200 до 800, кратно 10");
  const { error } = await createClient()
    .from("sat_official_results")
    .upsert({ student_id: studentId, exam_date: input.date, verbal: input.verbal, math: input.math }, { onConflict: "student_id,exam_date" });
  if (error) throw new Error(error.message.includes("_check") ? "Баллы раздела — от 200 до 800, кратно 10" : error.message);
}

export async function deleteOfficial(id: string) {
  const { error } = await createClient().from("sat_official_results").delete().eq("id", id);
  if (error) throw error;
}

export async function loadMockRank(studentId: string): Promise<MockRank | null> {
  const { data, error } = await createClient().rpc("my_mock_rank", { p_student: studentId });
  if (error) return null;
  const row = ((data as MockRank[]) ?? [])[0];
  return row && row.total_students > 0 ? row : null;
}

export interface RankPoint {
  mock_id: string;
  mock_title: string;
  mock_date: string;
  place: number;
  total_students: number;
  score: number;
}

/** Место в группе по каждому моку — для статистики ученика (только своё место, без чужих имён). */
export async function loadRankHistory(studentId: string): Promise<RankPoint[]> {
  const { data, error } = await createClient().rpc("mock_rank_history", { p_student: studentId });
  if (error) return [];
  return ((data as RankPoint[]) ?? []).filter((r) => r.total_students > 0);
}

/** Свои отметки по занятиям SAT (не office hours) — для серий и ачивок. */
export async function loadMyMarks(studentId: string): Promise<MyMark[]> {
  const { data, error } = await createClient()
    .from("lesson_marks")
    .select("lesson_id, attendance, homework, lessons!inner(lesson_date, status, kind, groups!inner(course_id))")
    .eq("student_id", studentId);
  if (error) return [];
  type Row = { lesson_id: string; attendance: MyMark["attendance"]; homework: MyMark["homework"]; lessons: { lesson_date: string; status: string; kind?: string; groups: { course_id: string } } };
  return ((data as unknown as Row[]) ?? [])
    .filter((r) => r.lessons && r.lessons.status === "planned" && (r.lessons.kind ?? "lesson") === "lesson" && r.lessons.groups?.course_id === "sat")
    .map((r) => ({ lesson_id: r.lesson_id, attendance: r.attendance, homework: r.homework, lesson_date: r.lessons.lesson_date }))
    .sort((a, b) => a.lesson_date.localeCompare(b.lesson_date));
}

/** Занятия с домашкой (и с отметкой «сегодня без ДЗ»): последние заданные (до сегодня включительно). */
export async function loadHomeworkLessons(today: string, limit = 6): Promise<LessonRow[]> {
  const { data, error } = await createClient()
    .from("lessons")
    .select(LESSON_COLUMNS)
    .or("homework.neq.,no_homework.is.true")
    .lte("lesson_date", today)
    .eq("status", "planned")
    .order("lesson_date", { ascending: false })
    .order("starts_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return ((data as unknown as LessonRow[]) ?? []).filter((l) => l.groups?.course_id === "sat");
}

// ---------- Ачивки ----------

export interface Achievement {
  id: string;
  group: "streak" | "mocks" | "practice" | "month";
  title: string;
  hint: string;
  icon: string;
  earned: boolean;
  /** прогресс к следующему уровню, если ещё не получена */
  progress?: { value: number; goal: number };
}

/** Самая длинная и текущая серия подряд идущих значений, удовлетворяющих условию. */
function streaks<T>(list: T[], ok: (x: T) => boolean): { best: number; current: number } {
  let best = 0;
  let run = 0;
  for (const x of list) {
    run = ok(x) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { best, current: run };
}

function tiered(
  id: string,
  group: Achievement["group"],
  icon: string,
  value: number,
  tiers: number[],
  title: (n: number) => string,
  hint: (n: number) => string,
): Achievement[] {
  // показываем полученные уровни и один следующий
  const out: Achievement[] = [];
  for (const n of tiers) {
    if (value >= n) out.push({ id: `${id}-${n}`, group, icon, title: title(n), hint: hint(n), earned: true });
    else {
      out.push({ id: `${id}-${n}`, group, icon, title: title(n), hint: hint(n), earned: false, progress: { value, goal: n } });
      break;
    }
  }
  return out;
}

export interface AchievementInput {
  marks: MyMark[];
  mocks: { mock: MockRow; result: MockResultRow }[];
  official: OfficialResult[];
  practiceResults: ResultsData["practiceResults"];
  practices: ResultsData["practices"];
  studentId: string;
  /** цель ученика — для ачивки «Цель достигнута» */
  target?: number | null;
}

/**
 * Ачивки SAT. Пороги подобраны по данным потока 2 за первые 3 месяца (≈44 учебных дня, 20 практисов, 5 моков),
 * чтобы к середине курса у лучших было примерно половина уровней, а верхние — только к концу курса и за сильный рост.
 */
export function computeAchievements(input: AchievementInput): Achievement[] {
  const out: Achievement[] = [];
  const isPresent = (m: MyMark) => m.attendance === "present" || m.attendance === "late";

  // 1) Серии. Посещаемость — по учебным дням (отметка ставится на оба урока дня), домашки — по заданиям
  const days = new Map<string, MyMark[]>();
  input.marks
    .filter((m) => m.attendance !== null)
    .forEach((m) => days.set(m.lesson_date, [...(days.get(m.lesson_date) ?? []), m]));
  const dayList = [...days.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([, l]) => l);
  const att = streaks(dayList, (l) => l.every(isPresent));
  out.push(
    ...tiered("att", "streak", "🔥", att.best, [25, 50, 75], (n) => `${n} дней подряд`, (n) => `${n} учебных дней подряд без единого пропуска`),
  );
  const hw = input.marks.filter((m) => m.homework !== null);
  const hws = streaks(hw, (m) => m.homework === "done");
  out.push(...tiered("hw", "streak", "📚", hws.best, [20, 40, 60, 80], (n) => `ДЗ ×${n} подряд`, (n) => `${n} домашних заданий подряд сделаны полностью`));
  const hwShare = hw.length >= 30 ? Math.round((100 * hw.filter((m) => m.homework === "done").length) / hw.length) : 0;
  out.push({
    id: "hw-95",
    group: "streak",
    icon: "🎯",
    title: "ДЗ 95%+",
    hint: "Сделано полностью 95% домашек и больше (от 30 заданий)",
    earned: hwShare >= 95,
    progress: hw.length >= 30 ? { value: hwShare, goal: 95 } : undefined,
  });

  // 2) Моки (вместе с официальным SAT)
  const totals = [
    ...input.mocks.map((m) => ({ date: mockSortKey(m.mock), total: m.result.total ?? 0, verbal: m.result.verbal ?? 0, math: m.result.math ?? 0 })),
    ...input.official.map((o) => ({ date: o.exam_date, total: o.total, verbal: o.verbal, math: o.math })),
  ]
    .filter((t) => t.total > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const top = totals.length ? Math.max(...totals.map((t) => t.total)) : 0;
  out.push(...tiered("mock-top", "mocks", "🏅", top, [1200, 1300, 1400, 1500, 1550], (n) => `Первые ${n}`, (n) => `Набрать ${n}+ на моке или SAT`));
  const fromFirst = totals.length >= 2 ? Math.max(0, Math.max(...totals.slice(1).map((t) => t.total)) - totals[0].total) : 0;
  out.push(
    ...tiered("mock-grow", "mocks", "🚀", fromFirst, [150, 250, 350], (n) => `+${n} от первого`, (n) => `Лучший результат выше первого мока на ${n} баллов`),
  );
  let bestJump = 0;
  for (let i = 1; i < totals.length; i++) bestJump = Math.max(bestJump, totals[i].total - totals[i - 1].total);
  out.push(...tiered("mock-jump", "mocks", "📈", bestJump, [100, 150], (n) => `+${n} за один мок`, (n) => `Результат выше прошлого мока на ${n} баллов`));
  const bestVerbal = totals.length ? Math.max(...totals.map((t) => t.verbal)) : 0;
  const bestMath = totals.length ? Math.max(...totals.map((t) => t.math)) : 0;
  out.push(
    { id: "verbal-700", group: "mocks", icon: "📖", title: "Verbal 700+", hint: "700 и больше по Verbal на моке или SAT", earned: bestVerbal >= 700, progress: totals.length ? { value: bestVerbal, goal: 700 } : undefined },
    { id: "math-750", group: "mocks", icon: "📐", title: "Math 750+", hint: "750 и больше по Math на моке или SAT", earned: bestMath >= 750, progress: totals.length ? { value: bestMath, goal: 750 } : undefined },
  );
  if (input.target) {
    out.push({
      id: "mock-target",
      group: "mocks",
      icon: "👑",
      title: "Цель достигнута",
      hint: `Набрать свою цель ${input.target} на моке или SAT`,
      earned: top >= input.target,
      progress: totals.length ? { value: top, goal: input.target } : undefined,
    });
  }

  // 3) Практисы (первая попытка — честный результат; перерешивание — отдельно)
  const mine = input.practiceResults.filter((r) => r.student_id === input.studentId);
  const byPractice = new Map<string, number[]>();
  mine
    .slice()
    .sort((a, b) => a.attempt - b.attempt)
    .forEach((r) => byPractice.set(r.practice_id, [...(byPractice.get(r.practice_id) ?? []), r.correct]));
  const maxOf = new Map(input.practices.map((p) => [p.id, p.max_score]));
  const done = input.practices
    .filter((p) => byPractice.has(p.id))
    .slice()
    .sort((a, b) => a.practice_date.localeCompare(b.practice_date))
    .map((p) => ({ first: (byPractice.get(p.id) as number[])[0] / (maxOf.get(p.id) || 1), all: byPractice.get(p.id) as number[], max: maxOf.get(p.id) || 1 }));
  out.push(...tiered("pr-count", "practice", "✏️", done.length, [25, 40, 50], (n) => `${n} практисов`, (n) => `Сделать ${n} практисов`));
  const p80 = done.filter((d) => d.first >= 0.8).length;
  out.push(...tiered("pr-80", "practice", "✅", p80, [5, 10, 20], (n) => `${n} практисов на 80%+`, (n) => `${n} практисов с первой попытки на 80% и выше`));
  const p90 = done.filter((d) => d.first >= 0.9).length;
  out.push(...tiered("pr-90", "practice", "💎", p90, [3, 8, 15], (n) => `${n} практисов на 90%+`, (n) => `${n} практисов с первой попытки на 90% и выше`));
  const stable = streaks(done, (d) => d.first >= 0.7);
  out.push(...tiered("pr-stable", "practice", "🧱", stable.best, [5, 10], (n) => `${n} подряд на 70%+`, (n) => `${n} практисов подряд с первой попытки на 70% и выше`));

  // 4) Месяцы: всё посещено / все ДЗ сделаны (в месяце не меньше 8 отмеченных занятий)
  const months = new Map<string, MyMark[]>();
  input.marks.forEach((m) => months.set(m.lesson_date.slice(0, 7), [...(months.get(m.lesson_date.slice(0, 7)) ?? []), m]));
  const fullAttendance = [...months.values()].filter((l) => {
    const a = l.filter((m) => m.attendance !== null);
    return a.length >= 8 && a.every(isPresent);
  }).length;
  const fullHomework = [...months.values()].filter((l) => {
    const h = l.filter((m) => m.homework !== null);
    return h.length >= 8 && h.every((m) => m.homework === "done");
  }).length;
  const perfect = [...months.values()].filter((l) => {
    const a = l.filter((m) => m.attendance !== null);
    const h = l.filter((m) => m.homework !== null);
    return a.length >= 8 && h.length >= 8 && a.every(isPresent) && h.every((m) => m.homework === "done");
  }).length;
  out.push(
    ...tiered("month-att", "month", "📅", fullAttendance, [2, 4, 6], (n) => `${n} мес. без пропусков`, (n) => `${n} месяцев, в которых посещены все занятия`),
  );
  out.push(...tiered("month-hw", "month", "🏆", fullHomework, [1, 3], (n) => (n === 1 ? "Месяц ДЗ 100%" : `${n} мес. ДЗ 100%`), (n) => `${n === 1 ? "Месяц" : `${n} месяца`}, в котором сделаны все домашки полностью`));
  out.push(...tiered("month-perfect", "month", "🌟", perfect, [1, 2], (n) => (n === 1 ? "Идеальный месяц" : `${n} идеальных месяца`), () => "Месяц без пропусков и со всеми домашками на 100%"));

  return out;
}

/** Делает ссылки в тексте кликабельными (http/https). */
export function linkParts(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  const re = /https?:\/\/[^\s)]+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: m[0], href: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export interface MyAttendance {
  lesson_id: string;
  lesson_date: string;
  starts_at: string;
  title: string;
  topic: string;
  attendance: "present" | "late" | "absent";
  late_min: number | null;
}

/** Посещаемость ученика по занятиям SAT, новые сверху. */
export async function loadMyAttendance(studentId: string): Promise<MyAttendance[]> {
  const { data, error } = await createClient()
    .from("lesson_marks")
    .select("lesson_id, attendance, late_min, lessons!inner(lesson_date, starts_at, title, topic, status, kind, groups!inner(course_id))")
    .eq("student_id", studentId)
    .not("attendance", "is", null);
  if (error) throw new Error(error.message);
  type Row = Pick<MyAttendance, "lesson_id" | "attendance" | "late_min"> & {
    lessons: Pick<MyAttendance, "lesson_date" | "starts_at" | "title" | "topic"> & { status: string; kind?: string; groups: { course_id: string } };
  };
  return ((data as unknown as Row[]) ?? [])
    .filter((r) => r.lessons.status === "planned" && (r.lessons.kind ?? "lesson") === "lesson" && r.lessons.groups?.course_id === "sat")
    .map(({ lessons: l, ...m }) => ({ ...m, lesson_date: l.lesson_date, starts_at: l.starts_at, title: l.title, topic: l.topic }))
    .sort((a, b) => `${b.lesson_date}${b.starts_at}`.localeCompare(`${a.lesson_date}${a.starts_at}`));
}
