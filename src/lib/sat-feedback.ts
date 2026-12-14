"use client";

import { createClient } from "@/lib/supabase/client";

/** «Мои сильные стороны / Мои точки роста» — до трёх пунктов, отдельно Verbal и Math (migration-sat-feedback.sql). */
export interface SatFeedback {
  student_id: string;
  subject: "verbal" | "math";
  strengths: string[];
  growth: string[];
  author_name: string;
  updated_at: string;
}

export const FEEDBACK_MAX = 3;

export async function loadSatFeedback(studentId: string): Promise<SatFeedback[]> {
  const { data, error } = await createClient()
    .from("sat_feedback")
    .select("student_id, subject, strengths, growth, author_name, updated_at")
    .eq("student_id", studentId);
  if (error) return [];
  return (data as SatFeedback[]) ?? [];
}

export async function canWriteSatFeedback(studentId: string, subject: "verbal" | "math"): Promise<boolean> {
  const { data, error } = await createClient().rpc("can_write_sat_feedback", { p_student: studentId, p_subject: subject });
  return !error && data === true;
}

export async function saveSatFeedback(studentId: string, subject: "verbal" | "math", strengths: string[], growth: string[]): Promise<void> {
  const { error } = await createClient().rpc("sat_feedback_save", {
    p_student: studentId,
    p_subject: subject,
    p_strengths: strengths,
    p_growth: growth,
  });
  if (error) throw new Error(error.message);
}

export interface SatTeacher {
  group_id: string;
  user_id: string;
  full_name: string;
  subject: "verbal" | "math" | null;
}

/** Учителя групп ученика — чтобы в расписании писать «Math · Ануар ұстаз» */
export async function loadMySatTeachers(): Promise<SatTeacher[]> {
  const { data, error } = await createClient().rpc("my_sat_teachers");
  if (error) return [];
  return (data as SatTeacher[]) ?? [];
}
