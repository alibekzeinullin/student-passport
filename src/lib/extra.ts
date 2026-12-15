"use client";

import { createClient } from "@/lib/supabase/client";
import { friendly } from "@/lib/groups";

/** Заявка на доп. занятие: учитель → куратор. */
export interface ExtraRequest {
  id: string;
  group_id: string;
  group_name: string;
  student_ids: string[];
  student_names: string[];
  comment: string;
  status: "new" | "scheduled" | "done";
  scheduled_at: string | null;
  done_at: string | null;
  done_by_name: string;
  created_by: string;
  created_by_name: string;
  created_at: string;
}

function fail(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01") {
    throw new Error("В базе нет заявок на доп. занятия — нужно применить supabase/migration-sat-13.sql");
  }
  throw new Error(friendly(error.message ?? ""));
}

export async function loadExtraRequests(): Promise<ExtraRequest[]> {
  const { data, error } = await createClient().rpc("sat_extra_list");
  fail(error);
  return (data as ExtraRequest[]) ?? [];
}

export async function createExtraRequest(input: { groupId: string; studentIds: string[]; comment: string }) {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from("sat_extra_requests").insert({
    group_id: input.groupId,
    student_ids: input.studentIds,
    comment: input.comment.trim(),
    created_by: auth.user?.id,
  });
  fail(error);
}

/** Куратор назначает время (null — снять). */
export async function scheduleExtra(id: string, at: string | null) {
  const { error } = await createClient()
    .from("sat_extra_requests")
    .update({ scheduled_at: at, status: at ? "scheduled" : "new" })
    .eq("id", id);
  fail(error);
}

export async function setExtraDone(id: string, done: boolean, scheduledAt: string | null) {
  const { error } = await createClient()
    .from("sat_extra_requests")
    .update({ status: done ? "done" : scheduledAt ? "scheduled" : "new" })
    .eq("id", id);
  fail(error);
}

export async function deleteExtra(id: string) {
  const { error } = await createClient().from("sat_extra_requests").delete().eq("id", id);
  fail(error);
}

/** «2026-12-10» + «17:00» по Астане → ISO с поясом. */
export function astanaIso(date: string, time: string): string {
  return `${date}T${time}:00+05:00`;
}

/** Дата и время по Астане для показа и для полей ввода. */
export function astanaParts(iso: string): { date: string; time: string; label: string } {
  const d = new Date(iso);
  const date = d.toLocaleDateString("sv-SE", { timeZone: "Asia/Almaty" });
  const time = d.toLocaleTimeString("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit" });
  const day = d.toLocaleDateString("ru-RU", { timeZone: "Asia/Almaty", weekday: "short", day: "numeric", month: "short" });
  return { date, time, label: `${day}, ${time}` };
}

/** Доп. занятие, назначенное ученику (видит сам ученик в расписании) */
export interface MyExtraLesson {
  id: string;
  scheduled_at: string;
  status: "new" | "scheduled" | "done";
  curator_name: string;
}

export async function loadMyExtraLessons(): Promise<MyExtraLesson[]> {
  const { data, error } = await createClient().rpc("my_extra_lessons");
  if (error) return [];
  return (data as MyExtraLesson[]) ?? [];
}
