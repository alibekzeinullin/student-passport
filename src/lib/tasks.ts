import { createClient } from "@/lib/supabase/client";
import { addTaskFiles, removeAllTaskFiles, type TaskFile } from "@/lib/task-files";

/** Задачи команды (канбан): To do / In progress / Done */
export type TaskStatus = "todo" | "doing" | "done";
/** Доски менторства и SAT отдельно; команда SAT менторские не получает (правила в базе) */
export type TaskSection = "mentoring" | "sat";
export type TaskPriority = "urgent" | "normal" | "low";

export interface StaffTask {
  id: string;
  board_id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  created_by: string | null;
  assignee: string | null;
  due_on: string | null;
  done_at: string | null;
  created_at: string;
  updated_at: string;
  /** фото и скрины */
  staff_task_files?: TaskFile[];
}

export interface TaskBoard {
  id: string;
  name: string;
  section: TaskSection;
  created_by: string | null;
}

export interface TeamMember {
  user_id: string;
  full_name: string;
  /** в чьих задачах участвует */
  sections: TaskSection[];
  /** видит все задачи SAT (Максат ұстаз и Admin) */
  sees_all_tasks?: boolean;
}

export const TASK_COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "done", label: "Done" },
];

export const PRIORITY: Record<TaskPriority, { label: string; color: string }> = {
  urgent: { label: "срочно", color: "#dc2626" },
  normal: { label: "обычно", color: "#d97706" },
  low: { label: "не срочно", color: "#64748b" },
};

const COLS = "id, board_id, title, description, status, priority, created_by, assignee, due_on, done_at, created_at, updated_at";

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function loadTasks(): Promise<StaffTask[]> {
  const { data, error } = await createClient()
    .from("staff_tasks")
    .select(`${COLS}, staff_task_files(id, path, name, created_by)`)
    .order("created_at", { ascending: false })
    .order("created_at", { referencedTable: "staff_task_files" });
  fail(error);
  return (data as StaffTask[]) ?? [];
}

export async function loadTeam(): Promise<TeamMember[]> {
  const supabase = createClient();
  const [members, roles] = await Promise.all([
    supabase.from("staff_members").select("user_id, full_name, sees_all_tasks").eq("active", true).order("full_name"),
    supabase.from("staff_roles").select("user_id, role"),
  ]);
  fail(members.error);
  fail(roles.error);
  const of = (id: string) => ((roles.data as { user_id: string; role: string }[]) ?? []).filter((r) => r.user_id === id).map((r) => r.role);
  return ((members.data as { user_id: string; full_name: string; sees_all_tasks: boolean }[]) ?? []).map((m) => {
    const r = of(m.user_id);
    const sections: TaskSection[] = [];
    if (r.includes("head") || r.includes("mentor")) sections.push("mentoring");
    if (r.includes("head") || r.some((x) => x.startsWith("sat_"))) sections.push("sat");
    return { ...m, sections };
  });
}

export async function createTask(input: { board_id: string; title: string; description: string; priority: TaskPriority; assignee: string | null; due_on: string | null }, photos: File[] = []) {
  const { data, error } = await createClient()
    .from("staff_tasks")
    .insert({ ...input, title: input.title.trim(), description: input.description.trim() })
    .select("id")
    .single();
  fail(error);
  if (photos.length) {
    try {
      await addTaskFiles((data as { id: string }).id, photos);
    } catch (err) {
      throw new Error(`Задача создана, но фото не прикрепились. Откройте задачу и добавьте их ещё раз. (${(err as Error).message})`);
    }
  }
}

export async function updateTask(id: string, patch: Partial<Pick<StaffTask, "board_id" | "title" | "description" | "status" | "priority" | "assignee" | "due_on">>) {
  const { error, count } = await createClient().from("staff_tasks").update(patch, { count: "exact" }).eq("id", id);
  fail(error);
  if (!count) throw new Error("Это чужая задача: менять её может тот, кто задал, или исполнитель");
}

export async function deleteTask(id: string, files: TaskFile[] = []) {
  await removeAllTaskFiles(files);
  const { error, count } = await createClient().from("staff_tasks").delete({ count: "exact" }).eq("id", id);
  fail(error);
  if (!count) throw new Error("Удалить задачу может тот, кто её задал");
}

const RANK: Record<TaskPriority, number> = { urgent: 0, normal: 1, low: 2 };

/** Порядок в колонке: сначала мои, потом срочные, по сроку, новые; в Done — мои, потом недавно сделанные. */
export function compareTasks(userId: string | undefined) {
  const mine = (t: StaffTask) => (userId && t.assignee === userId ? 0 : 1);
  return (a: StaffTask, b: StaffTask) =>
    mine(a) - mine(b) ||
    (a.status === "done" && b.status === "done"
      ? (b.done_at ?? "").localeCompare(a.done_at ?? "")
      : RANK[a.priority] - RANK[b.priority] || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || b.created_at.localeCompare(a.created_at));
}

export async function loadMyOpenTasks(userId: string, section: TaskSection): Promise<StaffTask[]> {
  const { data, error } = await createClient()
    .from("staff_tasks")
    .select(`${COLS}, task_boards!inner(section)`)
    .eq("task_boards.section", section)
    .eq("assignee", userId)
    .neq("status", "done");
  fail(error);
  return ((data as unknown as StaffTask[]) ?? []).sort(compareTasks(userId));
}

// ---------------- Доски ----------------

function boardError(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (error.code === "23505") throw new Error("Доска с таким названием уже есть");
  if (error.code === "23503") throw new Error("На доске есть задачи (возможно, личные — их видят только автор и исполнитель), поэтому удалить её нельзя");
  throw new Error(error.message);
}

export async function loadBoards(): Promise<TaskBoard[]> {
  const { data, error } = await createClient().from("task_boards").select("id, name, section, created_by").order("created_at");
  fail(error);
  return (data as TaskBoard[]) ?? [];
}

export async function createBoard(name: string, section: TaskSection): Promise<string> {
  const { data, error } = await createClient().from("task_boards").insert({ name: name.trim(), section }).select("id").single();
  boardError(error);
  return (data as { id: string }).id;
}

export async function renameBoard(id: string, name: string) {
  const { error } = await createClient().from("task_boards").update({ name: name.trim() }).eq("id", id);
  boardError(error);
}

export async function deleteBoard(id: string) {
  const { error } = await createClient().from("task_boards").delete().eq("id", id);
  boardError(error);
}
