"use client";

import { createClient } from "@/lib/supabase/client";
import { friendly, type GroupStaffRow, type StaffOption } from "@/lib/groups";

export type Attendance = "present" | "late" | "absent";
export type Homework = "done" | "partial" | "none";
export type Activity = "high" | "mid" | "low";

export const ATTENDANCE: { value: Attendance; label: string }[] = [
  { value: "present", label: "был" },
  { value: "late", label: "опоздал" },
  { value: "absent", label: "нет" },
];
export const HOMEWORK: { value: Homework; label: string }[] = [
  { value: "done", label: "сдал" },
  { value: "partial", label: "частично" },
  { value: "none", label: "нет" },
];
export const ACTIVITY: { value: Activity; label: string }[] = [
  { value: "high", label: "высокая" },
  { value: "mid", label: "средняя" },
  { value: "low", label: "низкая" },
];

/** Слова (Verbal): «жизни» 0–3, 3 — выучил всё, 0 — все сердца сгорели. */
export type Words = 0 | 1 | 2 | 3;
export const WORDS: { value: "0" | "1" | "2" | "3"; label: string }[] = [
  { value: "0", label: "♡ 0" },
  { value: "1", label: "♥ 1" },
  { value: "2", label: "♥♥ 2" },
  { value: "3", label: "♥♥♥ 3" },
];

export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const WEEKDAYS_FULL = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];

/** Пример расписания для новой группы — потом меняется на сайте. */
export const EXAMPLE_SLOTS = [
  { weekday: 2, starts_at: "17:00", duration_min: 90, title: "Math" },
  { weekday: 4, starts_at: "18:30", duration_min: 90, title: "Verbal" },
  { weekday: 5, starts_at: "17:00", duration_min: 90, title: "Практис" },
];

/** «Не отмечено» показываем за последние 14 дней; исправлять отметки можно в любой день после занятия */
export const MARK_WINDOW_DAYS = 14;

export interface SlotRow {
  id: string;
  group_id: string;
  weekday: number;
  starts_at: string;
  duration_min: number;
  title: string;
  valid_from: string;
  valid_to: string | null;
  kind?: LessonKind;
}

export type LessonKind = "lesson" | "office_hours" | "info_session" | "mock";
export const LESSON_KIND_LABELS: Record<LessonKind, string> = { lesson: "Занятие", office_hours: "Office hours", info_session: "Инфосессия", mock: "Мок (экзамен)" };

export interface LessonRow {
  id: string;
  group_id: string;
  slot_id: string | null;
  slot_date: string | null;
  lesson_date: string;
  starts_at: string;
  duration_min: number;
  title: string;
  topic: string;
  /** office hours не отмечаются и не идут в посещаемость */
  kind?: LessonKind;
  /** домашнее задание, заданное на этом занятии */
  homework?: string;
  /** учитель отметил «сегодня без домашки» */
  no_homework?: boolean;
  status: "planned" | "cancelled";
  moved_from: string;
  teacher_id: string | null;
  /** office hours только для этих учеников (null — вся группа) */
  student_ids?: string[] | null;
  groups: { name: string; course_id: string; archived: boolean } | null;
}

export const LESSON_COLUMNS =
  "id, group_id, slot_id, slot_date, lesson_date, starts_at, duration_min, title, topic, kind, homework, no_homework, status, moved_from, teacher_id, student_ids, groups(name, course_id, archived)";

export interface RosterMark {
  student_id: string;
  full_name: string;
  class_name: string;
  attendance: Attendance | null;
  homework: Homework | null;
  activity: Activity | null;
  comment: string;
  /** слова на Verbal: 1–3 «жизни» */
  words: Words | null;
  /** на сколько минут опоздал; только при attendance = late, можно не указывать */
  late_min?: number | null;
}

export interface WeekData {
  lessons: LessonRow[];
  marked: Map<string, number>;
  staffLinks: GroupStaffRow[];
  staff: StaffOption[];
  groups: { id: string; name: string; archived: boolean }[];
}

function fail(error: { message: string; code?: string } | null): void {
  if (!error) return;
  const msg = error.message ?? "";
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202" || msg.includes("Could not find")) {
    throw new Error("В базе нет таблиц занятий — выполните supabase/migration-sat-2.sql (или setup-all.sql)");
  }
  throw new Error(friendly(msg));
}

/** ISO-дата в Астане (yyyy-mm-dd). */
export function isoDate(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Asia/Almaty" });
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Понедельник недели, в которой лежит дата. */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(iso, -dow);
}

export function isoWeekday(iso: string): number {
  return ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

export function hhmm(time: string): string {
  return time.slice(0, 5);
}

export function fmtDay(iso: string | null): string {
  if (!iso) return "без даты";
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export async function loadWeek(from: string, to: string): Promise<WeekData> {
  const supabase = createClient();
  const ens = await supabase.rpc("ensure_lessons", { p_from: from, p_to: to });
  fail(ens.error);
  const [lessons, marked, links, members, groups] = await Promise.all([
    supabase
      .from("lessons")
      .select(LESSON_COLUMNS)
      .gte("lesson_date", from)
      .lte("lesson_date", to)
      .order("lesson_date")
      .order("starts_at"),
    supabase.rpc("marked_lessons", { p_from: from, p_to: to }),
    supabase.from("group_staff").select("id, group_id, user_id, role, starts_on, ends_on, subject"),
    supabase.from("staff_members").select("user_id, full_name, active, staff_roles(role)").order("full_name"),
    supabase.from("groups").select("id, name, archived").eq("course_id", "sat").order("name"),
  ]);
  fail(lessons.error);
  fail(marked.error);
  fail(links.error);
  fail(members.error);
  fail(groups.error);
  type M = { user_id: string; full_name: string; active: boolean; staff_roles: { role: string }[] | null };
  return {
    lessons: ((lessons.data as unknown as LessonRow[]) ?? []).filter((l) => l.groups?.course_id === "sat"),
    marked: new Map(((marked.data as { lesson_id: string; marked: number }[]) ?? []).map((r) => [r.lesson_id, r.marked])),
    staffLinks: (links.data as GroupStaffRow[]) ?? [],
    staff: ((members.data as M[]) ?? []).map((m) => ({
      user_id: m.user_id,
      full_name: m.full_name,
      active: m.active,
      roles: (m.staff_roles ?? []).map((r) => r.role),
    })),
    groups: (groups.data as { id: string; name: string; archived: boolean }[]) ?? [],
  };
}

/** Учитель занятия: замена или учитель группы на дату. */
/** Предмет занятия по названию: «Math», «Математика» → math; «Verbal», «Reading», «English» → verbal. */
export function lessonSubject(title: string): "math" | "verbal" | null {
  const t = title.toLowerCase();
  if (/math|мат/.test(t)) return "math";
  if (/verbal|вербал|reading|writing|r&w|english|англ|grammar|граммат/.test(t)) return "verbal";
  return null;
}

export function lessonTeacher(lesson: LessonRow, links: GroupStaffRow[]): string | null {
  if (lesson.teacher_id) return lesson.teacher_id;
  const active = links.filter(
    (l) => l.group_id === lesson.group_id && l.role === "teacher" && l.starts_on <= lesson.lesson_date && (!l.ends_on || l.ends_on >= lesson.lesson_date),
  );
  // Учитель Math ведёт занятия по математике, учитель Verbal — по вербалу.
  // Без предмета (мок, практис, инфосессия, разбор) — проводит куратор группы.
  const subject = lessonSubject(lesson.title);
  if (subject) {
    const link = active.find((l) => l.subject === subject) || active.find((l) => !l.subject) || active[0];
    return link?.user_id ?? null;
  }
  const curator = links.find(
    (l) => l.group_id === lesson.group_id && l.role === "curator" && l.starts_on <= lesson.lesson_date && (!l.ends_on || l.ends_on >= lesson.lesson_date),
  );
  return curator?.user_id ?? active.find((l) => !l.subject)?.user_id ?? active[0]?.user_id ?? null;
}

/** Ведёт ли пользователь это занятие (учитель/куратор группы на дату или замена). */
export function isMyLesson(lesson: LessonRow, links: GroupStaffRow[], userId: string): boolean {
  if (lesson.teacher_id === userId) return true;
  return links.some(
    (l) => l.group_id === lesson.group_id && l.user_id === userId && l.starts_on <= lesson.lesson_date && (!l.ends_on || l.ends_on >= lesson.lesson_date),
  );
}

export async function loadRoster(lessonId: string): Promise<RosterMark[]> {
  const { data, error } = await createClient().rpc("lesson_roster", { p_lesson: lessonId });
  fail(error);
  return (data as RosterMark[]) ?? [];
}

export async function saveMarks(lessonId: string, topic: string, marks: RosterMark[], homework?: string, noHomework?: boolean) {
  const supabase = createClient();
  // Все ученики занятия: так снятая отметка тоже сохранится
  const rows = marks.map((m) => ({
      lesson_id: lessonId,
      student_id: m.student_id,
      attendance: m.attendance,
      homework: m.homework,
      activity: m.activity,
      comment: m.comment,
      words: m.words ?? null,
      late_min: m.attendance === "late" ? (m.late_min ?? null) : null,
    }));
  if (rows.length) {
    const { error } = await supabase.from("lesson_marks").upsert(rows, { onConflict: "lesson_id,student_id" });
    fail(error);
  }
  const patch: Record<string, string | boolean> = { topic: topic.trim() };
  if (noHomework !== undefined) patch.no_homework = noHomework;
  if (homework !== undefined) patch.homework = noHomework ? "" : homework.trim();
  const { error } = await supabase.from("lessons").update(patch).eq("id", lessonId);
  fail(error);
}

export async function updateLesson(id: string, patch: Partial<Pick<LessonRow, "lesson_date" | "starts_at" | "status" | "moved_from" | "teacher_id" | "topic" | "title" | "duration_min" | "homework">>) {
  const { error } = await createClient().from("lessons").update(patch).eq("id", id);
  fail(error);
}

export async function addExtraLesson(input: {
  groupId: string;
  date: string;
  time: string;
  duration: number;
  title: string;
  kind?: LessonKind;
  studentIds?: string[] | null;
}) {
  const { error } = await createClient().from("lessons").insert({
    kind: input.kind ?? "lesson",
    student_ids: input.kind === "office_hours" && input.studentIds?.length ? input.studentIds : null,
    group_id: input.groupId,
    lesson_date: input.date,
    starts_at: input.time,
    duration_min: input.duration,
    title: input.title.trim(),
  });
  fail(error);
}

/**
 * Предыдущее занятие группы (не отменённое) того же предмета: задавали ли на нём ДЗ. null — не нашли.
 * Verbal смотрит на прошлый Verbal, Math — на прошлый Math (ДЗ по Math в субботу не мешает Verbal в понедельник).
 */
export async function loadPrevLesson(lesson: Pick<LessonRow, "id" | "group_id" | "lesson_date" | "starts_at" | "title">): Promise<{ date: string; noHomework: boolean } | null> {
  const { data, error } = await createClient()
    .from("lessons")
    .select("id, lesson_date, starts_at, no_homework, title")
    .eq("group_id", lesson.group_id)
    .eq("kind", "lesson")
    .eq("status", "planned")
    .lte("lesson_date", lesson.lesson_date)
    .neq("id", lesson.id)
    .order("lesson_date", { ascending: false })
    .order("starts_at", { ascending: false })
    .limit(20);
  if (error) return null;
  type R = { id: string; lesson_date: string; starts_at: string; no_homework?: boolean; title: string | null };
  const subject = lessonSubject(lesson.title ?? "");
  const prev = ((data as R[]) ?? []).find(
    (r) => (r.lesson_date < lesson.lesson_date || r.starts_at < lesson.starts_at) && (!subject || lessonSubject(r.title ?? "") === subject),
  );
  return prev ? { date: prev.lesson_date, noHomework: Boolean(prev.no_homework) } : null;
}

export async function deleteLesson(id: string) {
  const { error } = await createClient().from("lessons").delete().eq("id", id);
  fail(error);
}

// --- Расписание группы ---

export async function loadSlots(): Promise<SlotRow[]> {
  const { data, error } = await createClient()
    .from("schedule_slots")
    .select("id, group_id, weekday, starts_at, duration_min, title, valid_from, valid_to, kind")
    .order("weekday")
    .order("starts_at");
  if (error) return [];
  return (data as SlotRow[]) ?? [];
}

export async function addSlot(groupId: string, slot: { weekday: number; starts_at: string; duration_min: number; title: string; kind?: LessonKind }) {
  const { error } = await createClient().from("schedule_slots").insert({ group_id: groupId, ...slot });
  fail(error);
}

/** Слот больше не действует с сегодняшнего дня; прошлые занятия и отметки остаются. */
export async function endSlot(slot: SlotRow, today: string) {
  const supabase = createClient();
  if (slot.valid_from >= today) {
    const { error } = await supabase.from("schedule_slots").delete().eq("id", slot.id);
    fail(error);
  } else {
    const { error } = await supabase.from("schedule_slots").update({ valid_to: addDays(today, -1) }).eq("id", slot.id);
    fail(error);
  }
}

export interface RosterStat {
  student_id: string;
  lessons_marked: number;
  attendance_pct: number | null;
  homework_pct: number | null;
  /** среднее по словам (1–3), если ставили */
  words_avg?: number | null;
  /** домашка отдельно по предметам */
  homework_verbal_pct?: number | null;
  homework_math_pct?: number | null;
}

export async function loadRosterStats(): Promise<Map<string, RosterStat>> {
  const { data, error } = await createClient().rpc("sat_roster_stats");
  if (error) return new Map();
  return new Map(((data as RosterStat[]) ?? []).map((r) => [r.student_id, r]));
}

export interface StudentSatInfo {
  lessons_marked: number;
  attendance_pct: number | null;
  homework_pct: number | null;
  stream_starts_on: string | null;
  weeks_total: number | null;
  /** среднее по словам (1–3) и сколько раз ставили */
  words_avg?: number | null;
  words_marked?: number | null;
}

export async function loadStudentSatInfo(studentId: string): Promise<StudentSatInfo | null> {
  const { data, error } = await createClient().rpc("sat_student_info", { p_student: studentId });
  if (error) return null;
  return ((data as StudentSatInfo[]) ?? [])[0] ?? null;
}

/** Ближайшие занятия ученика (неделя вперёд). */
export async function loadStudentUpcoming(from: string, to: string): Promise<LessonRow[]> {
  const supabase = createClient();
  await supabase.rpc("ensure_lessons", { p_from: from, p_to: to });
  const { data, error } = await supabase
    .from("lessons")
    .select(LESSON_COLUMNS)
    .gte("lesson_date", from)
    .lte("lesson_date", to)
    .order("lesson_date")
    .order("starts_at");
  if (error) return [];
  return (data as unknown as LessonRow[]) ?? [];
}

/** «Неделя 5 из 12» по дате начала потока. */
export function courseWeek(startsOn: string | null, weeksTotal: number | null, today: string): { week: number; total: number } | null {
  if (!startsOn || !weeksTotal) return null;
  const days = Math.floor((new Date(`${today}T12:00:00Z`).getTime() - new Date(`${startsOn}T12:00:00Z`).getTime()) / 86400000);
  if (days < 0) return { week: 0, total: weeksTotal };
  return { week: Math.min(weeksTotal, Math.floor(days / 7) + 1), total: weeksTotal };
}

// --- Office hours: кто пришёл и обратная связь (видят только сотрудники) ---

export interface OhNote {
  lesson_id: string;
  student_id: string;
  attended: boolean;
  comment: string;
  updated_at?: string;
}

export async function loadOhNotes(lessonId: string): Promise<OhNote[]> {
  const { data, error } = await createClient().from("office_hours_notes").select("lesson_id, student_id, attended, comment, updated_at").eq("lesson_id", lessonId);
  if (error) return [];
  return (data as OhNote[]) ?? [];
}

/** Сохранить: отмеченные или с комментарием — записать, остальные — удалить. Домашка — по желанию. */
export async function saveOhNotes(lessonId: string, rows: { student_id: string; attended: boolean; comment: string }[], homework?: string) {
  const supabase = createClient();
  const keep = rows.filter((r) => r.attended || r.comment.trim());
  const drop = rows.filter((r) => !r.attended && !r.comment.trim()).map((r) => r.student_id);
  if (keep.length) {
    const { error } = await supabase
      .from("office_hours_notes")
      .upsert(keep.map((r) => ({ lesson_id: lessonId, student_id: r.student_id, attended: r.attended, comment: r.comment.trim() })), { onConflict: "lesson_id,student_id" });
    fail(error);
  }
  if (drop.length) {
    const { error } = await supabase.from("office_hours_notes").delete().eq("lesson_id", lessonId).in("student_id", drop);
    fail(error);
  }
  if (homework !== undefined) {
    const { error } = await supabase.from("lessons").update({ homework: homework.trim() }).eq("id", lessonId);
    fail(error);
  }
}

export interface StudentOhNote extends OhNote {
  lesson_date: string;
  title: string;
}

/** Все office hours ученика с обратной связью — для карточки ученика у сотрудников. */
export async function loadStudentOhNotes(studentId: string): Promise<StudentOhNote[]> {
  const { data, error } = await createClient()
    .from("office_hours_notes")
    .select("lesson_id, student_id, attended, comment, updated_at, lessons!inner(lesson_date, title)")
    .eq("student_id", studentId);
  if (error) return [];
  type Row = OhNote & { lessons: { lesson_date: string; title: string } };
  return ((data as unknown as Row[]) ?? [])
    .map((r) => ({ ...r, lesson_date: r.lessons.lesson_date, title: r.lessons.title }))
    .sort((a, b) => b.lesson_date.localeCompare(a.lesson_date));
}

// --- Office hours: кому назначены и кто прочитал ---

/** Ученики группы сейчас — выбрать, кому назначить office hours. */
export async function loadGroupRoster(groupId: string): Promise<{ student_id: string; full_name: string }[]> {
  const { data, error } = await createClient().rpc("sat_group_roster", { p_group: groupId });
  if (error) return [];
  return (data as { student_id: string; full_name: string }[]) ?? [];
}

/** Office hours для всей группы (null) или для выбранных учеников. */
export async function setLessonStudents(lessonId: string, studentIds: string[] | null) {
  const { error } = await createClient().from("lessons").update({ student_ids: studentIds?.length ? studentIds : null }).eq("id", lessonId);
  fail(error);
}

/** Кто отметил «Прочитал»: lesson_id → student_id → время. Ученик видит только свои. */
export async function loadAcks(lessonIds: string[]): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  if (!lessonIds.length) return out;
  const { data, error } = await createClient().from("lesson_acks").select("lesson_id, student_id, acked_at").in("lesson_id", lessonIds);
  if (error) return out;
  for (const r of (data as { lesson_id: string; student_id: string; acked_at: string }[]) ?? []) {
    const m = out.get(r.lesson_id) ?? new Map<string, string>();
    m.set(r.student_id, r.acked_at);
    out.set(r.lesson_id, m);
  }
  return out;
}

export async function ackLesson(lessonId: string) {
  const { error } = await createClient().rpc("ack_lesson", { p_lesson: lessonId });
  fail(error);
}

// --- «Требует внимания» для учителей SAT ---

export interface AttentionRow {
  kind: "unmarked" | "oh_unread" | "test_review" | "risk" | "missed";
  group_id: string;
  group_name: string;
  ref_id: string | null;
  ref_date: string | null;
  student_id: string | null;
  student_name: string | null;
  detail: string;
  /** зона риска: причины по пунктам — что пропустил, какой мок упал */
  reasons?: string[];
}

const plural = (n: number, one: string, few: string, many: string) =>
  n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)}`;

/**
 * Зона риска понятным языком. База (sat_attention) отвечает, кто в риске; здесь добираем подробности:
 * какие занятия пропущены, на каком моке и по какому предмету упал балл.
 * «Нет цели / даты SAT» — не риск ученика, а незаполненные данные: одной строкой на группу.
 */
async function explainRisk(rows: AttentionRow[]): Promise<AttentionRow[]> {
  const risk = rows.filter((r) => r.kind === "risk" && r.student_id);
  if (!risk.length) return [];
  const supabase = createClient();
  const absentIds = risk.filter((r) => r.detail.includes("пропуска подряд")).map((r) => r.student_id as string);
  const mockIds = risk.filter((r) => r.detail.includes("мок упал")).map((r) => r.student_id as string);
  type MarkJoin = { student_id: string; attendance: string; lessons: { group_id: string; lesson_date: string; starts_at: string; title: string; topic: string } };
  type MockJoin = { student_id: string; total: number; verbal: number | null; math: number | null; mocks: { title: string; mock_date: string | null; created_at: string } };
  const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const [ab, mk, ro] = await Promise.all([
    absentIds.length
      ? supabase
          .from("lesson_marks")
          .select("student_id, attendance, lessons!inner(group_id, lesson_date, starts_at, title, topic, kind)")
          .in("student_id", absentIds)
          .not("attendance", "is", null)
          .eq("lessons.kind", "lesson")
          .gte("lessons.lesson_date", since)
      : Promise.resolve({ data: [] }),
    mockIds.length
      ? supabase
          .from("mock_results")
          .select("student_id, total, verbal, math, mocks!inner(title, mock_date, created_at, kind)")
          .in("student_id", mockIds)
          .eq("mocks.kind", "full")
          .not("total", "is", null)
      : Promise.resolve({ data: [] }),
    supabase.rpc("sat_roster"),
  ]);
  const marks = (ab.data as unknown as MarkJoin[]) ?? [];
  const mocks = (mk.data as unknown as MockJoin[]) ?? [];
  const size = new Map<string, number>();
  ((ro.data as { group_id: string | null }[]) ?? []).forEach((x) => x.group_id && size.set(x.group_id, (size.get(x.group_id) ?? 0) + 1));

  const absentReason = (r: AttentionRow): string => {
    // вся серия пропусков с последнего занятия назад, по дням: «2 дня подряд: пн — Verbal, Math; ср — Verbal, Math»
    const all = marks
      .filter((m) => m.student_id === r.student_id && m.lessons.group_id === r.group_id)
      .sort((a, b) => `${b.lessons.lesson_date}${b.lessons.starts_at}`.localeCompare(`${a.lessons.lesson_date}${a.lessons.starts_at}`));
    const end = all.findIndex((m) => m.attendance !== "absent");
    const streak = (end < 0 ? all : all.slice(0, end)).reverse();
    if (streak.length < 2) return "пропустил(а) два последних занятия подряд";
    const days = new Map<string, string[]>();
    streak.forEach(({ lessons: l }) => {
      days.set(l.lesson_date, [...(days.get(l.lesson_date) ?? []), `${l.title || "занятие"}${l.topic ? ` (${l.topic})` : ""}`]);
    });
    const list = [...days].map(([d, what]) => `${fmtDay(d)} — ${what.join(", ")}`).join("; ");
    return `пропустил(а) ${streak.length} ${plural(streak.length, "занятие", "занятия", "занятий")} подряд: ${list}`;
  };
  const mockReason = (r: AttentionRow): string => {
    const [cur, prev] = mocks
      .filter((m) => m.student_id === r.student_id)
      .sort((a, b) => (b.mocks.mock_date ?? b.mocks.created_at).localeCompare(a.mocks.mock_date ?? a.mocks.created_at));
    if (!cur || !prev) return "балл на последнем моке ниже прошлого";
    const name = (m: MockJoin) => m.mocks.title.split("·")[0].trim();
    const parts = ([["Verbal", cur.verbal, prev.verbal], ["Math", cur.math, prev.math]] as const)
      .filter(([, a, b]) => a !== null && b !== null)
      .map(([s, a, b]) => `${s} ${signed((a as number) - (b as number))}`)
      .join(", ");
    return `${name(cur)}${cur.mocks.mock_date ? ` (${fmtDay(cur.mocks.mock_date)})` : ""}: ${cur.total} — на ${prev.total - cur.total} ниже, чем ${name(prev)} (${prev.total})${parts ? `. ${parts}` : ""}`;
  };

  const out: AttentionRow[] = [];
  const noGoal = new Map<string, { row: AttentionRow; target: string[]; date: string[] }>();
  risk.forEach((r) => {
    const reasons: string[] = [];
    if (r.detail.includes("пропуска подряд")) reasons.push(absentReason(r));
    if (r.detail.includes("мок упал")) reasons.push(mockReason(r));
    if (reasons.length) out.push({ ...r, detail: reasons.join("; "), reasons });
    const g = noGoal.get(r.group_id) ?? { row: r, target: [], date: [] };
    if (/нет .*цели/.test(r.detail)) g.target.push(r.student_name ?? "");
    if (r.detail.includes("даты SAT")) g.date.push(r.student_name ?? "");
    noGoal.set(r.group_id, g);
  });
  noGoal.forEach(({ row, target, date }) => {
    const n = size.get(row.group_id) ?? 0;
    const line = (what: string, names: string[]) =>
      names.length >= n && n > 1 ? `у всей группы нет ${what} (${n} ${plural(n, "ученик", "ученика", "учеников")})` : `нет ${what}: ${names.join(", ")}`;
    const reasons = [target.length ? line("цели", target) : "", date.length ? line("даты SAT", date) : ""].filter(Boolean);
    if (reasons.length) out.push({ ...row, student_id: null, student_name: null, detail: reasons.join("; "), reasons });
  });
  return out;
}

export async function loadSatAttention(today: string): Promise<AttentionRow[]> {
  const supabase = createClient();
  // занятия за две недели должны существовать, чтобы найти неотмеченные
  await supabase.rpc("ensure_lessons", { p_from: addDays(today, -14), p_to: addDays(today, 7) });
  const [main, missed] = await Promise.all([supabase.rpc("sat_attention"), supabase.rpc("sat_missed_topics")]);
  const rows = main.error ? [] : ((main.data as AttentionRow[]) ?? []);
  // Пропуски занятий с темой: «Даир пропустил: Nonlinear functions»
  type Missed = { group_id: string; group_name: string; lesson_id: string; lesson_date: string; student_id: string; student_name: string; topic: string };
  const extra: AttentionRow[] = missed.error
    ? []
    : ((missed.data as Missed[]) ?? []).map((m) => ({
        kind: "missed",
        group_id: m.group_id,
        group_name: m.group_name,
        ref_id: m.lesson_id,
        ref_date: m.lesson_date,
        student_id: m.student_id,
        student_name: m.student_name,
        detail: m.topic,
      }));
  return [...rows.filter((r) => r.kind !== "risk"), ...(await explainRisk(rows)), ...extra];
}

/** Кто отмечен «был / опоздал» на сегодняшнем занятии группы — чтобы сразу допустить их к тесту. */
export async function loadPresentToday(groupId: string, today: string): Promise<string[]> {
  const supabase = createClient();
  const { data: ls } = await supabase.from("lessons").select("id").eq("group_id", groupId).eq("lesson_date", today).eq("kind", "lesson");
  const ids = ((ls as { id: string }[]) ?? []).map((l) => l.id);
  if (!ids.length) return [];
  const { data } = await supabase.from("lesson_marks").select("student_id, attendance").in("lesson_id", ids).in("attendance", ["present", "late"]);
  return Array.from(new Set(((data as { student_id: string }[]) ?? []).map((m) => m.student_id)));
}

/**
 * «Требует внимания» — только то, что относится к учителю.
 * Куратор группы, руководитель и старший учитель видят по группе всё.
 * Учитель: занятия и office hours, которые ведёт сам (по предмету), тесты своего предмета или созданные им,
 * зона риска — ученики его групп.
 */
export async function scopeAttention(
  rows: AttentionRow[],
  opts: { userId: string; wide: boolean; isMine: (l: LessonRow) => boolean },
): Promise<AttentionRow[]> {
  if (opts.wide || !rows.length) return rows;
  const supabase = createClient();
  const { data: linkData } = await supabase.from("group_staff").select("id, group_id, user_id, role, starts_on, ends_on, subject").eq("user_id", opts.userId);
  const today = new Date().toISOString().slice(0, 10);
  const myLinks = ((linkData as GroupStaffRow[]) ?? []).filter((l) => !l.ends_on || l.ends_on >= today);
  const curates = new Set(myLinks.filter((l) => l.role === "curator").map((l) => l.group_id));
  const lessonKinds = new Set<AttentionRow["kind"]>(["unmarked", "oh_unread", "missed"]);
  const lessonIds = [...new Set(rows.filter((r) => lessonKinds.has(r.kind) && r.ref_id && !curates.has(r.group_id)).map((r) => r.ref_id as string))];
  const testIds = [...new Set(rows.filter((r) => r.kind === "test_review" && r.ref_id && !curates.has(r.group_id)).map((r) => r.ref_id as string))];
  const [ls, ts] = await Promise.all([
    lessonIds.length ? supabase.from("lessons").select(`${LESSON_COLUMNS}, created_by`).in("id", lessonIds) : Promise.resolve({ data: [] }),
    testIds.length ? supabase.from("online_tests").select("id, title, created_by").in("id", testIds) : Promise.resolve({ data: [] }),
  ]);
  const lessons = new Map(((ls.data as unknown as (LessonRow & { created_by: string | null })[]) ?? []).map((l) => [l.id, l]));
  const tests = new Map(((ts.data as { id: string; title: string; created_by: string | null }[]) ?? []).map((t) => [t.id, t]));
  return rows.filter((r) => {
    if (curates.has(r.group_id)) return true;
    if (lessonKinds.has(r.kind)) {
      const l = r.ref_id ? lessons.get(r.ref_id) : undefined;
      if (!l) return false;
      if (l.created_by === opts.userId) return true;
      if (opts.isMine(l)) return true;
      // учитель, которого привязали к группе позже занятия: смотрим по предмету
      const subject = lessonSubject(l.title ?? "");
      return !!subject && myLinks.some((m) => m.group_id === r.group_id && m.role === "teacher" && m.subject === subject);
    }
    if (r.kind === "test_review") {
      const t = r.ref_id ? tests.get(r.ref_id) : undefined;
      if (!t) return false;
      if (t.created_by === opts.userId) return true;
      const subject = lessonSubject(t.title);
      return !!subject && myLinks.some((l) => l.group_id === r.group_id && l.role === "teacher" && l.subject === subject);
    }
    return myLinks.some((l) => l.group_id === r.group_id);
  });
}

/** Ближайший мок ученика (по расписанию его группы; права ученика ограничивают выборку его группами). */
export async function loadNextMock(today: string): Promise<Pick<LessonRow, "id" | "lesson_date" | "starts_at" | "title" | "duration_min"> | null> {
  const { data, error } = await createClient()
    .from("lessons")
    .select("id, lesson_date, starts_at, title, duration_min, groups!inner(course_id)")
    .eq("kind", "mock")
    .neq("status", "cancelled")
    .eq("groups.course_id", "sat")
    .gte("lesson_date", today)
    .order("lesson_date")
    .order("starts_at")
    .limit(1);
  if (error || !data?.length) return null;
  const r = data[0] as unknown as LessonRow;
  return { id: r.id, lesson_date: r.lesson_date, starts_at: r.starts_at, title: r.title, duration_min: r.duration_min };
}
