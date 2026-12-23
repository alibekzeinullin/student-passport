import { blockHref } from "@/lib/student-tabs";
import { createClient } from "@/lib/supabase/client";

/** Домашка менторства: задания (одно на группу/учеников) и их выполнение каждым учеником. */

export type HwSection = "none" | "essay" | "goals" | "activity" | "project" | "book" | "deadline" | "vision";
export type HwStatus = "todo" | "in_progress" | "partial" | "done";
export type HwMark = "done" | "partial" | "not_done";

export const HW_SECTION_LABELS: Record<HwSection, string> = {
  none: "Без раздела",
  essay: "Эссе",
  vision: "Vision Map (цели)",
  goals: "Цели на четверть",
  deadline: "Олимпиады и дедлайны",
  activity: "Activities и Honors",
  project: "Проекты",
  book: "Книги",
};

/** Куда ведёт кнопка «Открыть» у ученика. */
export const HW_SECTION_HREF: Record<HwSection, string | null> = {
  none: null,
  essay: blockHref("essays"),
  vision: blockHref("sec-vision"),
  goals: blockHref("sec-goals"),
  deadline: "/opportunities",
  activity: blockHref("sec-activities"),
  project: blockHref("sec-works"),
  book: blockHref("sec-books"),
};

export const HW_STATUS_LABELS: Record<HwStatus, string> = {
  todo: "Не сдано",
  in_progress: "Не сдано",
  partial: "Сдано частично",
  done: "Сдано",
};

export const HW_MARK_LABELS: Record<HwMark, string> = {
  done: "Принято",
  partial: "Не сделано",
  not_done: "Не сделано",
};

export interface HwFile {
  path: string;
  name: string;
  size: number;
}

export interface HwAssignment {
  id: string;
  title: string;
  description: string;
  resource_url: string;
  section: HwSection;
  due_date: string | null;
  group_ids: string[];
  created_at: string;
}

export interface HwItem {
  id: string;
  assignment_id: string;
  student_id: string;
  due_date: string | null;
  status: HwStatus;
  answer: string;
  links: string[];
  files: HwFile[];
  student_note: string;
  submitted_at: string | null;
  mentor_mark: HwMark | null;
  /** качество 1–5, если на встрече «сделал» */
  quality: number | null;
  mentor_comment: string;
  meeting_id: string | null;
  marked_at: string | null;
  carry_count: number;
  created_at: string;
}

/** Задание ученика вместе с описанием из общего задания. */
export interface HwTask extends HwItem {
  assignment: HwAssignment;
}

export interface HwTemplate {
  id: string;
  title: string;
  description: string;
  resource_url: string;
  section: HwSection;
}

export interface MentoringGroup {
  id: string;
  name: string;
  archived: boolean;
}

const ITEM_COLS =
  "id, assignment_id, student_id, due_date, status, answer, links, files, student_note, submitted_at, mentor_mark, quality, mentor_comment, meeting_id, marked_at, carry_count, created_at";
const ASSIGNMENT_COLS = "id, title, description, resource_url, section, due_date, group_ids, created_at";

function normItem(r: Record<string, unknown>): HwItem {
  return {
    ...(r as unknown as HwItem),
    links: Array.isArray(r.links) ? (r.links as string[]) : [],
    files: Array.isArray(r.files) ? (r.files as HwFile[]) : [],
  };
}

/** Задание закрыто, когда ментор принял его на встрече. */
export function isClosed(t: HwItem): boolean {
  return t.mentor_mark === "done";
}

/** Срок прошёл, а задание не сдано. */
export function isOverdue(t: HwItem, today: string): boolean {
  return !isClosed(t) && t.status !== "done" && Boolean(t.due_date) && (t.due_date as string) < today;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function fmtDue(d: string | null): string {
  if (!d) return "без срока";
  return new Date(`${d}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", weekday: "short" });
}

/** Ближайшая суббота (групповые встречи) — срок по умолчанию; если сегодня суббота — через неделю. */
export function nextSaturday(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  const add = ((6 - d.getUTCDay() + 7) % 7) || 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- Обновление блоков на странице ----------

const HW_EVENT = "sp-homework-changed";

/** Сообщить блокам «Домашка» на странице, что задания изменились (например, после встречи). */
export function notifyHomeworkChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(HW_EVENT));
}

export function onHomeworkChanged(fn: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(HW_EVENT, fn);
  return () => window.removeEventListener(HW_EVENT, fn);
}

// ---------- Загрузка ----------

async function attach(items: HwItem[]): Promise<HwTask[]> {
  if (!items.length) return [];
  const ids = [...new Set(items.map((i) => i.assignment_id))];
  const { data, error } = await createClient().from("homework_assignments").select(ASSIGNMENT_COLS).in("id", ids);
  if (error) throw error;
  const byId = new Map((data as HwAssignment[]).map((a) => [a.id, a]));
  return items.filter((i) => byId.has(i.assignment_id)).map((i) => ({ ...i, assignment: byId.get(i.assignment_id) as HwAssignment }));
}

/** Задания одного ученика (ученик — свои, ментор — любого). */
export async function loadStudentTasks(studentId: string): Promise<HwTask[]> {
  const { data, error } = await createClient()
    .from("homework_items")
    .select(ITEM_COLS)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return attach((data as Record<string, unknown>[]).map(normItem));
}

export interface HwBoard {
  assignments: HwAssignment[];
  items: HwItem[];
  groups: MentoringGroup[];
  /** ученик → группа менторства (null — без группы) */
  memberOf: Map<string, string | null>;
  templates: HwTemplate[];
}

/** Ментор: все задания, сдачи, группы менторства и шаблоны. */
export async function loadBoard(): Promise<HwBoard> {
  const supabase = createClient();
  const [a, i, g, e, t] = await Promise.all([
    supabase.from("homework_assignments").select(ASSIGNMENT_COLS).order("created_at", { ascending: false }).limit(300),
    supabase.from("homework_items").select(ITEM_COLS).order("created_at", { ascending: false }).limit(5000),
    supabase.from("groups").select("id, name, archived").eq("course_id", "mentoring").order("name"),
    supabase.from("enrollments").select("student_id, group_id").eq("course_id", "mentoring").is("ends_on", null),
    supabase.from("homework_templates").select("id, title, description, resource_url, section").order("sort").order("created_at"),
  ]);
  for (const r of [a, i, g, e, t]) if (r.error) throw r.error;
  return {
    assignments: a.data as HwAssignment[],
    items: (i.data as Record<string, unknown>[]).map(normItem),
    groups: g.data as MentoringGroup[],
    memberOf: new Map((e.data as { student_id: string; group_id: string | null }[]).map((x) => [x.student_id, x.group_id])),
    templates: t.data as HwTemplate[],
  };
}

/** Родитель по ссылке: задания ребёнка (без ответов). */
export interface ParentHwRow {
  id: string;
  title: string;
  due_date: string | null;
  status: HwStatus;
  mentor_mark: HwMark | null;
  quality: number | null;
  carry_count: number;
  submitted_at: string | null;
  created_at: string;
}

export async function loadParentHomework(token: string): Promise<ParentHwRow[]> {
  const { data, error } = await createClient().rpc("get_homework_by_parent_token", { p_token: token });
  if (error) throw error;
  return (data as ParentHwRow[]) ?? [];
}

// ---------- Ментор ----------

export async function assignHomework(input: {
  title: string;
  description: string;
  resourceUrl: string;
  section: HwSection;
  due: string | null;
  groupIds: string[];
  studentIds: string[];
}): Promise<string> {
  const { data, error } = await createClient().rpc("hw_assign", {
    p_title: input.title.trim(),
    p_description: input.description.trim(),
    p_resource_url: input.resourceUrl.trim(),
    p_section: input.section,
    p_due: input.due || null,
    p_group_ids: input.groupIds,
    p_student_ids: input.studentIds,
  });
  if (error) throw error;
  return data as string;
}

export async function updateAssignment(
  id: string,
  patch: Partial<Pick<HwAssignment, "title" | "description" | "resource_url" | "section" | "due_date">>,
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("homework_assignments").update(patch).eq("id", id);
  if (error) throw error;
  // новый срок — всем, у кого задание ещё не переносили
  if ("due_date" in patch) {
    const { error: e2 } = await supabase
      .from("homework_items")
      .update({ due_date: patch.due_date })
      .eq("assignment_id", id)
      .eq("carry_count", 0);
    if (e2) throw e2;
  }
}

export async function deleteAssignment(id: string): Promise<void> {
  const { error } = await createClient().from("homework_assignments").delete().eq("id", id);
  if (error) throw error;
}

export async function removeItem(id: string): Promise<void> {
  const { error } = await createClient().from("homework_items").delete().eq("id", id);
  if (error) throw error;
}

export async function setMentorComment(id: string, comment: string): Promise<void> {
  const { error } = await createClient().from("homework_items").update({ mentor_comment: comment.trim() }).eq("id", id);
  if (error) throw error;
}

/** Оценка задания на встрече: «x» — не сделал, 1–5 — сделал (качество), null — не оценено. */
export type HwGrade = "x" | 1 | 2 | 3 | 4 | 5 | null;

export function gradeOf(t: Pick<HwItem, "mentor_mark" | "quality">): HwGrade {
  if (t.mentor_mark === "not_done" || t.mentor_mark === "partial") return "x";
  if (t.mentor_mark === "done") return (t.quality ?? 3) as HwGrade;
  return null;
}

/** Оценка домашки за встречу по 5-балльной шкале: количество, качество и итог (как в базе). */
export function meetingHwScore(grades: HwGrade[]): { amount: number | null; quality: number | null; total: number | null } {
  const g = grades.filter((x) => x !== null);
  if (!g.length) return { amount: null, quality: null, total: null };
  const done = g.filter((x): x is 1 | 2 | 3 | 4 | 5 => x !== "x");
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const amount = r1((5 * done.length) / g.length);
  const quality = done.length ? r1(done.reduce((a, b) => a + b, 0) / done.length) : null;
  return { amount, quality, total: r1(quality === null ? amount : (amount + quality) / 2) };
}

/** На встрече: ✗ или 1–5 по заданиям. Возвращает итог 0–5 (null — ничего не отмечено). */
export async function markAtMeeting(
  meetingId: string,
  grades: { id: string; grade: HwGrade }[],
  carryDue: string | null,
): Promise<number | null> {
  const { data, error } = await createClient().rpc("hw_mark_items", {
    p_meeting: meetingId,
    p_marks: grades.map(({ id, grade }) =>
      grade === null ? { id, mark: null } : grade === "x" ? { id, mark: "not_done" } : { id, mark: "done", quality: grade },
    ),
    p_carry_due: carryDue,
  });
  if (error) throw error;
  return data === null ? null : Number(data);
}

/**
 * Оценка прямо в «Домашке» ученика, без формы встречи. Баллы считаются по встречам, поэтому оценка
 * привязывается к встрече: та, где задание уже оценивали; иначе первая встреча в день срока или позже;
 * иначе последняя встреча до сегодня. Без встреч оценить нельзя.
 */
export async function gradeTask(task: Pick<HwItem, "id" | "student_id" | "due_date" | "meeting_id" | "created_at">, grade: HwGrade, today: string): Promise<void> {
  let meetingId = task.meeting_id;
  if (!meetingId) {
    const { data, error } = await createClient()
      .from("meetings")
      .select("id, meeting_date")
      .eq("student_id", task.student_id)
      .lte("meeting_date", today)
      .order("meeting_date", { ascending: true });
    if (error) throw error;
    const list = (data as { id: string; meeting_date: string }[]) ?? [];
    const from = task.due_date ?? task.created_at.slice(0, 10);
    meetingId = list.find((m) => m.meeting_date >= from)?.id ?? list[list.length - 1]?.id ?? null;
  }
  if (!meetingId) throw new Error("У ученика ещё нет ни одной встречи — оценка привязывается к встрече. Добавьте встречу и оцените снова.");
  await markAtMeeting(meetingId, [{ id: task.id, grade }], null);
}

export async function saveGroup(id: string | null, name: string, archived = false): Promise<string> {
  const { data, error } = await createClient().rpc("hw_save_group", { p_id: id, p_name: name.trim(), p_archived: archived });
  if (error) throw error;
  return data as string;
}

export async function setStudentGroup(studentId: string, groupId: string | null): Promise<void> {
  const { error } = await createClient().rpc("hw_set_student_group", { p_student: studentId, p_group: groupId });
  if (error) throw error;
}

export async function saveTemplate(t: Omit<HwTemplate, "id">): Promise<void> {
  const { error } = await createClient().from("homework_templates").insert({ ...t, sort: 100 });
  if (error) throw error;
}

export async function deleteTemplate(id: string): Promise<void> {
  const { error } = await createClient().from("homework_templates").delete().eq("id", id);
  if (error) throw error;
}

// ---------- Ученик ----------

export async function updateSubmission(
  id: string,
  patch: Partial<Pick<HwItem, "status" | "answer" | "links" | "files" | "student_note">>,
): Promise<void> {
  const { error } = await createClient().from("homework_items").update(patch).eq("id", id);
  if (error) throw error;
}

const MAX_FILE = 20 * 1024 * 1024;

/** Загрузить файл сдачи в закрытое хранилище: homework/<ученик>/<задание>/<время>-<имя>. */
export async function uploadHwFile(studentId: string, itemId: string, file: File): Promise<HwFile> {
  if (file.size > MAX_FILE) throw new Error("Файл больше 20 МБ — загрузите его в Google Drive и вставьте ссылку");
  const safe = file.name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-80) || "file";
  const path = `${studentId}/${itemId}/${Date.now()}-${safe}`;
  const { error } = await createClient()
    .storage.from("homework")
    .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
  if (error) throw error;
  return { path, name: file.name, size: file.size };
}

export async function removeHwFile(path: string): Promise<void> {
  await createClient().storage.from("homework").remove([path]);
}

/** Ссылка на скачивание файла сдачи (на 10 минут). */
export async function hwFileUrl(path: string): Promise<string> {
  const { data, error } = await createClient().storage.from("homework").createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".0", "")} МБ`;
}

/** Нормализовать ссылку: добавить https://, отбросить мусор. */
export function cleanUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    return u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Сводка по заданиям ученика: для «Что не сделано», родителя и отчётов. */
export function summarize(tasks: Pick<HwItem, "status" | "mentor_mark" | "due_date" | "carry_count">[], today: string) {
  const open = tasks.filter((t) => t.mentor_mark !== "done");
  return {
    total: tasks.length,
    accepted: tasks.filter((t) => t.mentor_mark === "done").length,
    submitted: open.filter((t) => t.status === "done" || t.status === "partial").length,
    open: open.length,
    overdue: open.filter((t) => t.status !== "done" && t.due_date && t.due_date < today).length,
    carried: open.filter((t) => t.carry_count > 0).length,
  };
}
