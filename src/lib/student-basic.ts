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
  /** логин ученика (почта); пусто, если аккаунта нет */
  email: string;
  sat_note: string;
  entrance_date: string | null;
  entrance_verbal: number | null;
  entrance_math: number | null;
  entrance_note: string;
  /** вступительный в свободном формате: «SAT 1350», «17/20», «12/14» */
  entrance_result: string;
}

/** Контакты и базовая информация — через функцию: команда SAT не читает таблицу учеников напрямую. */
export async function loadStudentsBasic(ids: string[]): Promise<StudentBasic[]> {
  if (!ids.length) return [];
  const { data, error } = await createClient().rpc("sat_students_basic", { p_students: ids });
  if (error) return [];
  return (data as StudentBasic[]) ?? [];
}

export async function loadStudentBasic(studentId: string): Promise<StudentBasic | null> {
  return (await loadStudentsBasic([studentId]))[0] ?? null;
}

/** Ссылка для звонка: только цифры и «+». */
export function telHref(phone: string): string | null {
  const d = phone.replace(/[^\d+]/g, "");
  return d.replace(/\D/g, "").length >= 7 ? `tel:${d}` : null;
}

/** WhatsApp: казахстанский номер 8XXXXXXXXXX → 7XXXXXXXXXX. */
export function waHref(phone: string): string | null {
  let d = phone.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("8")) d = `7${d.slice(1)}`;
  if (d.length === 10) d = `7${d}`;
  return d.length >= 11 ? `https://wa.me/${d}` : null;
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

export async function saveStudentEntrance(b: Pick<StudentBasic, "id" | "entrance_date" | "entrance_result" | "entrance_note">) {
  const { error } = await createClient().rpc("set_student_entrance", {
    p_student: b.id,
    p_date: b.entrance_date || null,
    p_result: b.entrance_result,
    p_note: b.entrance_note,
  });
  if (error) throw new Error(friendly(error.message));
}

/** Возраст по дате рождения (полных лет). */
export function ageOf(birth: string | null, today: string): number | null {
  if (!birth) return null;
  const [y, m, d] = birth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}
