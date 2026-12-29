"use client";

import { createClient } from "@/lib/supabase/client";
import { friendly } from "@/lib/groups";

/**
 * «Материалы» SAT: база уроков (без дат и групп) выдаётся группам, уроки сами встают на занятия расписания.
 * Файлы — PDF и картинки в закрытом хранилище `materials`; ученик читает файл, только когда урок открыт (RLS).
 */

export type Subject = "verbal" | "math";
export type FileKind = "slides" | "task" | "homework";
export type OpenMode = "start" | "end" | "manual";

export const SUBJECT_LABEL: Record<Subject, string> = { verbal: "Verbal", math: "Math" };
export const FILE_LABEL: Record<FileKind, string> = { slides: "Презентация", task: "Задание с урока", homework: "Файл домашки" };
export const MODE_LABEL: Record<OpenMode, string> = { start: "в начале занятия", end: "после занятия", manual: "вручную" };

const BUCKET = "materials";
export const MAX_FILE_MB = 50;
export const FILE_ACCEPT = ".pdf,application/pdf,image/png,image/jpeg,image/webp";

function fail(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01") {
    throw new Error("В базе нет раздела «Материалы» — нужно применить supabase/migration-sat-materials.sql");
  }
  throw new Error(friendly(error.message ?? ""));
}

// ---------- ученик ----------

export interface MaterialFile {
  id: string;
  kind: FileKind;
  title: string;
  path: string;
  mime: string;
  pages: number | null;
}
export interface MyMaterialHomework {
  assignment_id: string;
  closes_at: string | null;
  pass_pct: number | null;
  questions: number;
  in_progress: boolean;
  score: number | null;
  max: number | null;
  late: boolean;
  /** номера заданий с ошибкой — после срока */
  wrong: number[] | null;
}
export interface MyMaterial {
  lesson_id: string;
  date: string;
  starts_at: string;
  subject: Subject;
  topic: string;
  files: MaterialFile[];
  homework: MyMaterialHomework | null;
}

export async function loadMyMaterials(): Promise<{ items: MyMaterial[]; next: string | null }> {
  const { data, error } = await createClient().rpc("my_materials");
  fail(error);
  return (data as { items: MyMaterial[]; next: string | null }) ?? { items: [], next: null };
}

/** Файл целиком — через права хранилища (без ссылок, которые можно переслать) */
export async function downloadMaterial(path: string): Promise<Blob> {
  const { data, error } = await createClient().storage.from(BUCKET).download(path);
  if (error || !data) throw new Error("Не получилось открыть файл. Обновите страницу или попробуйте позже.");
  return data;
}

// ---------- база уроков ----------

export interface MaterialBase {
  id: string;
  name: string;
  subject: Subject;
  created_by: string | null;
}
export interface BaseFile extends MaterialFile {
  size_bytes: number;
}
export interface BaseLesson {
  id: string;
  base_id: string;
  position: number;
  topic: string;
  homework_test_id: string | null;
  homework_ready: boolean;
  pass_pct: number;
  files: BaseFile[];
  homework: { title: string; questions: number } | null;
}

export async function loadBases(): Promise<MaterialBase[]> {
  const { data, error } = await createClient().from("material_bases").select("id, name, subject, created_by").order("subject", { ascending: false }).order("created_at");
  fail(error);
  return (data as MaterialBase[]) ?? [];
}

export async function createBase(name: string, subject: Subject): Promise<string> {
  const { data, error } = await createClient().from("material_bases").insert({ name: name.trim(), subject }).select("id").single();
  fail(error);
  return (data as { id: string }).id;
}

export async function renameBase(id: string, name: string) {
  const { error } = await createClient().from("material_bases").update({ name: name.trim() }).eq("id", id);
  fail(error);
}

export async function deleteBase(id: string) {
  const supabase = createClient();
  const { data: files } = await supabase.from("material_files").select("path, material_lessons!inner(base_id)").eq("material_lessons.base_id", id);
  const { data, error } = await supabase.from("material_bases").delete().eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("Удалить базу может её автор или руководитель");
  const paths = ((files as unknown as { path: string }[]) ?? []).map((f) => f.path);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export async function loadBaseLessons(baseId: string): Promise<BaseLesson[]> {
  const { data, error } = await createClient()
    .from("material_lessons")
    .select("id, base_id, position, topic, homework_test_id, homework_ready, pass_pct, material_files(id, kind, title, path, mime, size_bytes, pages, created_at), online_tests(title, test_sections(test_questions(count)))")
    .eq("base_id", baseId)
    .order("position")
    .order("created_at");
  fail(error);
  type Raw = Omit<BaseLesson, "files" | "homework"> & {
    material_files: (BaseFile & { created_at: string })[];
    online_tests: { title: string; test_sections: { test_questions: { count: number }[] }[] } | null;
  };
  return ((data as unknown as Raw[]) ?? []).map(({ material_files, online_tests: t, ...l }) => ({
    ...l,
    files: [...(material_files ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    homework: t ? { title: t.title, questions: t.test_sections.reduce((s, x) => s + (x.test_questions?.[0]?.count ?? 0), 0) } : null,
  }));
}

export async function addBaseLessons(baseId: string, topics: string[], from: number): Promise<string[]> {
  const { data, error } = await createClient()
    .from("material_lessons")
    .insert(topics.map((topic, i) => ({ base_id: baseId, topic, position: from + i })))
    .select("id, position");
  fail(error);
  return ((data as { id: string; position: number }[]) ?? []).sort((a, b) => a.position - b.position).map((r) => r.id);
}

export async function updateBaseLesson(id: string, patch: Partial<Pick<BaseLesson, "topic" | "homework_test_id" | "homework_ready" | "pass_pct">>) {
  const { error } = await createClient().from("material_lessons").update(patch).eq("id", id);
  fail(error);
}

/** Новый порядок уроков: одним запросом, чтобы планы групп пересчитались один раз */
export async function reorderBaseLessons(baseId: string, lessons: BaseLesson[]) {
  const rows = lessons.map((l, i) => ({ id: l.id, base_id: baseId, topic: l.topic, position: i + 1 }));
  const { error } = await createClient().from("material_lessons").upsert(rows, { onConflict: "id" });
  fail(error);
}

export async function deleteBaseLesson(lesson: BaseLesson) {
  const supabase = createClient();
  const { error } = await supabase.from("material_lessons").delete().eq("id", lesson.id);
  fail(error);
  if (lesson.files.length) await supabase.storage.from(BUCKET).remove(lesson.files.map((f) => f.path));
}

/** Подходит ли файл; иначе — понятная причина */
export function fileProblem(file: File): string | null {
  const name = file.name.toLowerCase();
  if (/\.(pptx?|key|docx?|odp|odt)$/.test(name)) return `«${file.name}»: сохраните как PDF (Файл → Скачать → PDF) и загрузите PDF`;
  if (!/\.(pdf|png|jpe?g|webp)$/.test(name)) return `«${file.name}»: можно загрузить PDF, PNG или JPG`;
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `«${file.name}»: больше ${MAX_FILE_MB} МБ — уменьшите файл`;
  return null;
}

function mimeOf(file: File): string {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  return ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
}

export async function uploadMaterial(lesson: { id: string; base_id: string }, kind: FileKind, file: File) {
  const problem = fileProblem(file);
  if (problem) throw new Error(problem);
  const supabase = createClient();
  const mime = mimeOf(file);
  const path = `${lesson.base_id}/${lesson.id}/${crypto.randomUUID()}.${mime.split("/")[1].replace("jpeg", "jpg")}`;
  let pages: number | null = null;
  if (mime === "application/pdf") {
    try {
      const { pdfPageCount } = await import("@/lib/pdf-view");
      pages = await pdfPageCount(file);
    } catch {
      pages = null; // не смогли посчитать страницы — файл всё равно загрузим
    }
  }
  const { error } = await supabase.storage.from(BUCKET).upload(path, new Blob([file], { type: mime }), { contentType: mime, cacheControl: "31536000" });
  if (error) throw new Error(`«${file.name}» не загрузился: ${friendly(error.message)}`);
  const { error: rowErr } = await supabase
    .from("material_files")
    .insert({ lesson_id: lesson.id, kind, title: file.name.replace(/\.[^.]+$/, ""), path, mime, size_bytes: file.size, pages });
  if (rowErr) {
    await supabase.storage.from(BUCKET).remove([path]);
    fail(rowErr);
  }
}

export async function deleteMaterialFile(file: { id: string; path: string }) {
  const supabase = createClient();
  const { error } = await supabase.from("material_files").delete().eq("id", file.id);
  fail(error);
  await supabase.storage.from(BUCKET).remove([file.path]);
}

export function fmtSize(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return mb >= 0.95 ? `${mb.toFixed(1).replace(".", ",")} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

// ---------- загрузка папки: одна папка — один урок ----------

export interface FolderLesson {
  topic: string;
  files: { file: File; kind: FileKind }[];
}

export function guessKind(name: string): FileKind {
  const n = name.toLowerCase();
  if (/(^|[^a-zа-я])(hw|homework|дз)([^a-zа-я]|$)|home ?work|домаш/.test(n)) return "homework";
  if (/презент|present|slide|слайд|lecture|лекци|theory|теори/.test(n)) return "slides";
  if (/задани|classwork|worksheet|practice|практи|exercise|task|class ?work/.test(n)) return "task";
  return "slides";
}

/** Файлы выбранной папки → уроки. Подпапка = урок; файлы без подпапки — каждый своим уроком. */
export function parseFolder(files: File[]): { lessons: FolderLesson[]; skipped: string[] } {
  const skipped: string[] = [];
  const map = new Map<string, FolderLesson>();
  const natural = new Intl.Collator("ru", { numeric: true });
  const clean = (s: string) => s.replace(/^\s*(урок|lesson|день|day|unit)?\s*[№#]?\s*\d+\s*[.)\-–—_:]*\s*/i, "").trim() || s.trim();
  for (const file of [...files].sort((a, b) => natural.compare(a.webkitRelativePath || a.name, b.webkitRelativePath || b.name))) {
    if (file.name.startsWith(".") || file.name === "Thumbs.db" || file.name === "desktop.ini") continue;
    const problem = fileProblem(file);
    if (problem) {
      skipped.push(problem);
      continue;
    }
    const parts = (file.webkitRelativePath || file.name).split("/");
    const folder = parts.length > 2 ? parts[1] : null;
    const key = folder ?? file.name;
    const item = map.get(key) ?? { topic: clean(folder ?? file.name.replace(/\.[^.]+$/, "")), files: [] };
    const inner = parts.length > 3 ? parts.slice(2).join(" ") : file.name;
    let kind = guessKind(inner);
    // второй «просто файл» в папке урока — это задание, а не ещё одна презентация
    if (kind === "slides" && item.files.some((f) => f.kind === "slides") && !/презент|present|slide|слайд/i.test(inner)) kind = "task";
    item.files.push({ file, kind });
    map.set(key, item);
  }
  return { lessons: [...map.values()], skipped };
}

// ---------- уроки групп ----------

export interface GroupPlan {
  group_id: string;
  subject: Subject;
  base_id: string;
  start_id: string | null;
  starts_on: string;
  open_mode: OpenMode;
}
export interface GroupMaterialRow {
  lesson_id: string;
  lesson_date: string;
  starts_at: string;
  status: "planned" | "cancelled";
  subject: Subject;
  material_id: string | null;
  topic: string | null;
  pinned: boolean;
  no_material: boolean;
  opens_at: string | null;
  is_open: boolean;
  early: boolean;
  files: { id: string; kind: FileKind; title: string; pages: number | null }[];
  hw_test_id: string | null;
  hw_ready: boolean;
  assignment_id: string | null;
  hw_opens_at: string | null;
  hw_closes_at: string | null;
  submitted: number;
  students: number;
  avg_pct: number | null;
  hard: number[] | null;
}

export async function loadGroupPlans(): Promise<GroupPlan[]> {
  const { data, error } = await createClient().from("group_material_plans").select("group_id, subject, base_id, start_id, starts_on, open_mode");
  fail(error);
  return (data as GroupPlan[]) ?? [];
}

export async function loadGroupMaterials(groupId: string, from: string, to: string): Promise<GroupMaterialRow[]> {
  const { data, error } = await createClient().rpc("group_materials", { p_group: groupId, p_from: from, p_to: to });
  fail(error);
  return (data as GroupMaterialRow[]) ?? [];
}

export async function saveGroupPlan(p: { groupId: string; subject: Subject; baseId: string | null; startId: string | null; from: string; mode: OpenMode }) {
  const { error } = await createClient().rpc("save_group_plan", {
    p_group: p.groupId,
    p_subject: p.subject,
    p_base: p.baseId,
    p_start: p.startId,
    p_from: p.from,
    p_mode: p.mode,
  });
  fail(error);
}

export async function setLessonMaterial(lessonId: string, action: "pin" | "none" | "auto", materialId: string | null = null) {
  const { error } = await createClient().rpc("set_lesson_material", { p_lesson: lessonId, p_action: action, p_material: materialId });
  fail(error);
}

export async function openLessonMaterial(lessonId: string, open: boolean) {
  const { error } = await createClient().rpc("open_lesson_material", { p_lesson: lessonId, p_open: open });
  fail(error);
}
