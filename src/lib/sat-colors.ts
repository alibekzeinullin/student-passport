/**
 * Цвета SAT — одинаковые везде (расписание, тесты, результаты), чтобы по цвету сразу понимать, что это:
 * Math, Verbal, практис, мок, office hours, инфосессия.
 */
import { lessonSubject, type LessonRow } from "@/lib/lessons";

export const SAT_COLORS = {
  math: "#2a9d8f",
  verbal: "#4f6bd8",
  lesson: "#78716c",
  practice: "#a67c00",
  mock: "#dc2626",
  partial: "#ea580c",
  office_hours: "#7c3aed",
  info_session: "#0284c7",
  extra: "#d97706",
} as const;

export type SatEventType = keyof typeof SAT_COLORS;

export const SAT_EVENT_LABELS: Record<SatEventType, string> = {
  math: "Math",
  verbal: "Verbal",
  lesson: "Занятие",
  practice: "Практис",
  mock: "Мок",
  partial: "Partial mock",
  office_hours: "Office hours",
  info_session: "Инфосессия",
  extra: "Доп. занятие",
};

/** Вид занятия для цвета: office hours / инфосессия / мок / практис / Math / Verbal / просто занятие. */
export function lessonEventType(l: Pick<LessonRow, "kind" | "title">): SatEventType {
  if (l.kind === "office_hours") return "office_hours";
  if (l.kind === "info_session") return "info_session";
  if (l.kind === "mock") return "mock";
  const t = (l.title ?? "").toLowerCase();
  if (/практис|practice/.test(t)) return "practice";
  if (/\bmock\b|мок/.test(t)) return "mock";
  return lessonSubject(l.title ?? "") ?? "lesson";
}
