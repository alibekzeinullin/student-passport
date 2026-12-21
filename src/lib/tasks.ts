import { createClient } from "@/lib/supabase/client";

/** Задачи команды (канбан): To do / In progress / Done */
export type TaskStatus = "todo" | "doing" | "done";
export type TaskPriority = "urgent" | "normal" | "low";

export interface StaffTask {
  id: string;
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
}

export interface TeamMember {
  user_id: string;
  full_name: string;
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

const COLS = "id, title, description, status, priority, created_by, assignee, due_on, done_at, created_at, updated_at";

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function loadTasks(): Promise<StaffTask[]> {
  const { data, error } = await createClient().from("staff_tasks").select(COLS).order("created_at", { ascending: false });
  fail(error);
  return (data as StaffTask[]) ?? [];
}

export async function loadTeam(): Promise<TeamMember[]> {
  const { data, error } = await createClient().from("staff_members").select("user_id, full_name").eq("active", true).order("full_name");
  fail(error);
  return (data as TeamMember[]) ?? [];
}

export async function createTask(input: { title: string; description: string; priority: TaskPriority; assignee: string | null; due_on: string | null }) {
  const { error } = await createClient()
    .from("staff_tasks")
    .insert({ ...input, title: input.title.trim(), description: input.description.trim() });
  fail(error);
}

export async function updateTask(id: string, patch: Partial<Pick<StaffTask, "title" | "description" | "status" | "priority" | "assignee" | "due_on">>) {
  const { error } = await createClient().from("staff_tasks").update(patch).eq("id", id);
  fail(error);
}

export async function deleteTask(id: string) {
  const { error, count } = await createClient().from("staff_tasks").delete({ count: "exact" }).eq("id", id);
  fail(error);
  if (!count) throw new Error("Удалить задачу может тот, кто её задал, или руководитель");
}
