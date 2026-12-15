"use client";

/**
 * Предпросмотр кабинета ученика сотрудником («Посмотреть как ученик»).
 * Пока он включён: все запросы к базе идут с заголовком x-preview-student и только на чтение (GET) —
 * база отдаёт данные этого ученика и не даёт ничего записать (migration-student-preview.sql);
 * любые записи сайт останавливает ещё до отправки.
 */
export interface PreviewState {
  studentId: string;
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
