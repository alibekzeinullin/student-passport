"use client";

/**
 * Предпросмотр для руководителя: «Посмотреть как ученик» и «Посмотреть как сотрудник».
 * Пока он включён, все запросы к базе идут только на чтение (GET) с заголовком x-preview-student или x-preview-user —
 * база отвечает так, будто вошёл этот ученик или сотрудник, и не даёт ничего записать
 * (migration-student-preview.sql, migration-staff-preview.sql); любые записи сайт останавливает ещё до отправки.
 */
export interface PreviewState {
  /** student — кабинет ученика; staff — сайт глазами сотрудника (учителя, куратора) */
  kind?: "student" | "staff";
  /** ученик (kind = student) */
  studentId: string;
  /** сотрудник (kind = staff) */
  userId?: string;
  name: string;
  /** куда вернуться по «Выйти из предпросмотра» */
  back: string;
}

const KEY = "sp-preview-student";
let cached: PreviewState | null | undefined;

export function getPreview(): PreviewState | null {
  if (cached !== undefined) return cached;
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(KEY);
    cached = raw ? (JSON.parse(raw) as PreviewState) : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function startPreview(state: PreviewState) {
  cached = state;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
    // открываем ту вкладку кабинета, на которой ученик обычно — SAT для учеников SAT
    localStorage.removeItem("sp-dashboard-tab");
  } catch {
    /* без хранилища предпросмотр живёт до перезагрузки */
  }
}

export function stopPreview(): PreviewState | null {
  const was = getPreview();
  cached = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ничего */
  }
  return was;
}

export const PREVIEW_READONLY = "Предпросмотр: только просмотр — изменения не сохраняются";
