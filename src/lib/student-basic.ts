"use client";

import { createClient } from "@/lib/supabase/client";
import { friendly } from "@/lib/groups";

/** Базовая информация об ученике для команды SAT: школа, класс, день рождения, контакты, важное, вступительный. */
export interface StudentBasic {
  id: string;
  school: string;
  class_name: string;
  birth_date: string | null;
  phone: string;
  parent_name: string;
  parent_phone: string;
  sat_note: string;
  entrance_date: string | null;
  entrance_verbal: number | null;
  entrance_math: number | null;
  entrance_note: string;
}

const COLS = "id, school, class_name, birth_date, phone, parent_name, parent_phone, sat_note, entrance_date, entrance_verbal, entrance_math, entrance_note";

export async function loadStudentBasic(studentId: string): Promise<StudentBasic | null> {
  const { data, error } = await createClient().from("students").select(COLS).eq("id", studentId).maybeSingle();
  if (error) return null;
  return (data as StudentBasic) ?? null;
}

export async function saveStudentBasic(b: StudentBasic) {
  const { error } = await createClient().rpc("set_student_basic", {
    p_student: b.id,
    p_school: b.school,
    p_class: b.class_name,
    p_birth: b.birth_date || null,
    p_phone: b.phone,
    p_parent_name: b.parent_name,
    p_parent_phone: b.parent_phone,
    p_note: b.sat_note,
  });
  if (error) throw new Error(friendly(error.message));
}

export async function saveStudentEntrance(b: Pick<StudentBasic, "id" | "entrance_date" | "entrance_verbal" | "entrance_math" | "entrance_note">) {
  const { error } = await createClient().rpc("set_student_entrance", {
    p_student: b.id,
    p_date: b.entrance_date || null,
    p_verbal: b.entrance_verbal,
    p_math: b.entrance_math,
    p_note: b.entrance_note,
  });
  if (error) throw new Error(error.message.includes("check") ? "Баллы вступительного — от 200 до 800" : friendly(error.message));
}

/** Возраст по дате рождения (полных лет). */
export function ageOf(birth: string | null, today: string): number | null {
  if (!birth) return null;
  const [y, m, d] = birth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}
