"use client";

import { createClient } from "@/lib/supabase/client";
import { friendly } from "@/lib/groups";

/** Отчёт куратора о проведённом office hours или доп. занятии. */
export type SessionKind = "office_hours" | "extra";
export const SESSION_LABELS: Record<SessionKind, string> = { office_hours: "Office hours", extra: "Доп. занятие" };

export interface SessionReport {
  id: string;
  kind: SessionKind;
  held_on: string;
  topic: string;
  duration_min: number;
  feedback: string;
  group_id: string | null;
  student_ids: string[];
  extra_id: string | null;
  lesson_id: string | null;
  created_by: string | null;
}
export type SessionReportInput = Omit<SessionReport, "id" | "created_by"> & { id?: string };

const COLS = "id, kind, held_on, topic, duration_min, feedback, group_id, student_ids, extra_id, lesson_id, created_by";

function fail(error: { message: string } | null) {
  if (error) throw new Error(friendly(error.message));
}

export async function loadSessionReports(): Promise<SessionReport[]> {
  const { data, error } = await createClient().from("sat_session_reports").select(COLS).order("held_on", { ascending: false }).order("created_at", { ascending: false });
  fail(error);
  return (data as SessionReport[]) ?? [];
}

/** Отчёт о доп. занятии сам отмечает заявку «проведено» (триггер в базе). */
export async function saveSessionReport({ id, ...r }: SessionReportInput) {
  const row = { ...r, topic: r.topic.trim(), feedback: r.feedback.trim() };
  const table = createClient().from("sat_session_reports");
  if (!id) return fail((await table.insert(row)).error);
  const { error, count } = await table.update(row, { count: "exact" }).eq("id", id);
  fail(error);
  if (!count) throw new Error("Изменить отчёт может тот, кто его написал, или руководитель");
}

export async function deleteSessionReport(id: string) {
  const { error, count } = await createClient().from("sat_session_reports").delete({ count: "exact" }).eq("id", id);
  fail(error);
  if (!count) throw new Error("Удалить отчёт может тот, кто его написал, или руководитель");
}

/** Office hours из расписания — чтобы напомнить, по каким ещё нет отчёта. */
export interface OhLesson {
  id: string;
  group_id: string;
  lesson_date: string;
  duration_min: number;
  title: string;
  student_ids: string[] | null;
}
export async function loadPastOfficeHours(from: string, today: string): Promise<OhLesson[]> {
  const { data, error } = await createClient()
    .from("lessons")
    .select("id, group_id, lesson_date, duration_min, title, student_ids")
    .eq("kind", "office_hours")
    .eq("status", "planned")
    .gte("lesson_date", from)
    .lte("lesson_date", today)
    .order("lesson_date", { ascending: false });
  fail(error);
  return (data as OhLesson[]) ?? [];
}

/** 95 → «1 ч 35 мин» */
export function fmtDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} ч` : "", m || !h ? `${m} мин` : ""].filter(Boolean).join(" ");
}
