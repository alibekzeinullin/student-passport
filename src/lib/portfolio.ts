"use client";

import { createClient } from "@/lib/supabase/client";
import type { Deadline } from "@/lib/deadlines";
import type { StudentProfile } from "@/lib/types";
import type { StudentWork } from "@/lib/works";

export type PortfolioCategory = "volunteer" | "club" | "sport" | "leadership" | "work" | "art" | "research" | "award" | "other";
export type PortfolioStatus = "pending" | "approved" | "rejected";

export const PORTFOLIO_CATEGORIES: Record<PortfolioCategory, string> = {
  volunteer: "Волонтёрство",
  club: "Клубы и кружки",
  sport: "Спорт",
  leadership: "Лидерство",
  work: "Работа и стажировки",
  art: "Творчество",
  research: "Исследования и курсы",
  award: "Награды",
  other: "Другое",
};

/** Ручная запись: ученик добавляет, ментор подтверждает. */
export interface PortfolioItem {
  id: string;
  student_id: string;
  category: PortfolioCategory;
  title: string;
  organization: string;
  role: string;
  description: string;
  start_date: string | null;
  end_date: string | null;
  hours_per_week: number | null;
  weeks_per_year: number | null;
  link: string;
  status: PortfolioStatus;
  mentor_comment: string;
  sort: number;
  created_at: string;
  /** Activities или Honors (Common App) */
  kind?: PortfolioKind;
  /** Классы, в которые шла активность / получена награда */
  grade_levels?: number[] | null;
  /** Когда: в учебное время, на каникулах, весь год */
  timing?: ActivityTiming | null;
  /** Уровень награды */
  recognition?: HonorLevel | null;
  /** Оценка ментора для Honors: сильное / среднее */
  strength?: HonorStrength | null;
}

export type PortfolioKind = "activity" | "honor";
export type ActivityTiming = "school" | "break" | "all_year";
export type HonorLevel = "school" | "regional" | "national" | "international";
export type HonorStrength = "strong" | "medium";

export const ACTIVITY_LIMIT = 10;
export const HONOR_LIMIT = 5;
export const GRADE_LEVELS = [8, 9, 10, 11, 12];

export const TIMING_LABELS: Record<ActivityTiming, string> = {
  school: "в учебное время",
  break: "на каникулах",
  all_year: "весь год",
};

export const HONOR_LEVEL_LABELS: Record<HonorLevel, string> = {
  school: "Школа",
  regional: "Город / регион",
  national: "Страна",
  international: "Мир",
};

export const HONOR_STRENGTH_LABELS: Record<HonorStrength, string> = {
  strong: "сильное",
  medium: "среднее",
};

/** Activities или Honors: записи без kind считаем по категории (награды — Honors). */
export function kindOf(i: Pick<PortfolioItem, "kind" | "category">): PortfolioKind {
  return i.kind ?? (i.category === "award" ? "honor" : "activity");
}

export function gradesLabel(levels: number[] | null | undefined): string {
  if (!levels || levels.length === 0) return "";
  const sorted = [...levels].sort((a, b) => a - b);
  const contiguous = sorted.every((v, i) => i === 0 || v === sorted[i - 1] + 1);
  if (sorted.length > 1 && contiguous) return `${sorted[0]}–${sorted.at(-1)} класс`;
  return `${sorted.join(", ")} класс`;
}

/** Строка портфолио — и ручная, и собранная сайтом сама. */
export interface PortfolioEntry {
  key: string;
  source: "manual" | "olympiad" | "activity" | "work" | "test";
  group: string;
  title: string;
  detail: string;
  period: string;
  result: string;
  link: string;
  item?: PortfolioItem;
}

function fail(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205") throw new Error("В базе нет таблицы портфолио — нужно применить supabase/migration-mentoring-goals.sql");
  throw new Error(error.message);
}

export async function loadPortfolio(studentId: string): Promise<PortfolioItem[]> {
  const { data, error } = await createClient().from("portfolio_items").select("*").eq("student_id", studentId).order("start_date", { ascending: false, nullsFirst: false });
  if (error) return [];
  return ((data as PortfolioItem[]) ?? []).map((i) => ({ ...i, hours_per_week: i.hours_per_week === null ? null : Number(i.hours_per_week) }));
}

export async function loadPortfolioByParentToken(token: string): Promise<PortfolioItem[]> {
  const { data, error } = await createClient().rpc("get_portfolio_by_parent_token", { p_token: token });
  if (error) return [];
  return (data as PortfolioItem[]) ?? [];
}

export type PortfolioDraft = Omit<PortfolioItem, "id" | "status" | "mentor_comment" | "sort" | "created_at" | "strength"> & {
  id?: string;
  sort?: number;
};

export async function savePortfolioItem(item: PortfolioDraft) {
  const row = {
    student_id: item.student_id,
    category: item.category,
    title: item.title.trim(),
    organization: item.organization.trim(),
    role: item.role.trim(),
    description: item.description.trim(),
    start_date: item.start_date || null,
    end_date: item.end_date || null,
    hours_per_week: item.hours_per_week,
    weeks_per_year: item.weeks_per_year,
    link: item.link.trim(),
    ...(item.kind ? { kind: item.kind } : {}),
    ...(item.grade_levels !== undefined ? { grade_levels: item.grade_levels } : {}),
    ...(item.timing !== undefined ? { timing: item.timing } : {}),
    ...(item.recognition !== undefined ? { recognition: item.recognition } : {}),
    ...(item.id ? {} : { sort: item.sort ?? 0 }),
  };
  const supabase = createClient();
  const { error } = item.id ? await supabase.from("portfolio_items").update(row).eq("id", item.id) : await supabase.from("portfolio_items").insert(row);
  fail(error);
}

/** Ментор: подтвердить / вернуть на доработку с комментарием. */
export async function reviewPortfolioItem(id: string, status: PortfolioStatus, comment: string) {
  const { error } = await createClient().from("portfolio_items").update({ status, mentor_comment: comment.trim() }).eq("id", id);
  fail(error);
}

/** Порядок по приоритету: sort = позиция в списке. */
export async function setPortfolioOrder(ids: string[]) {
  const supabase = createClient();
  for (const [index, id] of ids.entries()) {
    const { error } = await supabase.from("portfolio_items").update({ sort: index }).eq("id", id);
    fail(error);
  }
}

/** Ментор: пометка Honors «сильное / среднее». */
export async function setHonorStrength(id: string, strength: HonorStrength | null) {
  const { error } = await createClient().from("portfolio_items").update({ strength }).eq("id", id);
  fail(error);
}

export async function deletePortfolioItem(id: string) {
  const { error } = await createClient().from("portfolio_items").delete().eq("id", id);
  fail(error);
}

function monthYear(iso: string | null): string {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("ru-RU", { month: "short", year: "numeric" });
}

export function periodOf(start: string | null, end: string | null): string {
  if (!start && !end) return "";
  if (start && !end) return `с ${monthYear(start)} — сейчас`;
  if (!start) return `до ${monthYear(end)}`;
  return `${monthYear(start)} — ${monthYear(end)}`;
}

const RESULT_LABELS: Record<string, string> = { prize: "Призёр", advanced: "Прошёл на следующий этап" };

/** Уже есть в Honors — такую олимпиаду второй раз не показываем и не предлагаем. */
export function inHonors(items: PortfolioItem[], title: string): boolean {
  const t = title.trim().toLowerCase();
  return items.some((i) => kindOf(i) === "honor" && i.title.toLowerCase().includes(t));
}

/** Подпись награды из «Возможностей» с результатом. */
export function honorTitle(d: Deadline): string {
  return `${d.title} — ${(RESULT_LABELS[d.result ?? ""] ?? d.result ?? "").toLowerCase()}`.slice(0, 100);
}

/** Портфолио для PDF: Honors и Activities по приоритету, олимпиады с результатом, проекты и экзамены. */
export function buildPortfolio(input: {
  student: Pick<StudentProfile, "testScores">;
  deadlines: Deadline[];
  works: StudentWork[];
  items: PortfolioItem[];
}): PortfolioEntry[] {
  const out: PortfolioEntry[] = [];
  const approved = input.items.filter((i) => i.status === "approved").sort((a, b) => a.sort - b.sort);
  for (const i of approved) {
    const honor = kindOf(i) === "honor";
    const hours = i.hours_per_week ? `${i.hours_per_week} ч/нед${i.weeks_per_year ? `, ${i.weeks_per_year} нед/год` : ""}` : "";
    out.push({
      key: `m-${i.id}`,
      source: "manual",
      group: honor ? "Honors" : "Activities",
      title: honor ? i.title : i.role || i.title,
      detail: (honor ? [i.recognition ? HONOR_LEVEL_LABELS[i.recognition] : ""] : [i.organization, PORTFOLIO_CATEGORIES[i.category], hours]).filter(Boolean).join(" · "),
      period: gradesLabel(i.grade_levels) || periodOf(i.start_date, i.end_date),
      result: i.description,
      link: i.link,
      item: i,
    });
  }
  for (const d of input.deadlines) {
    if (!d.result || inHonors(approved, d.title)) continue;
    out.push({ key: `d-${d.id}`, source: "olympiad", group: "Олимпиады и конкурсы", title: d.title, detail: "", period: monthYear(d.dueDate), result: RESULT_LABELS[d.result] ?? d.result, link: d.url });
  }
  for (const w of input.works) {
    if (w.status === "idea" || !w.title) continue;
    out.push({
      key: `w-${w.id}`,
      source: "work",
      group: w.kind === "research" ? "Исследования" : "Проекты",
      title: w.title,
      detail: [w.myRole && `роль: ${w.myRole}`, w.kind === "research" ? w.question : w.problem].filter(Boolean).join(" · "),
      period: w.status === "done" ? "завершён" : "в работе",
      result: w.results || w.competition,
      link: w.links[0]?.url ?? "",
    });
  }
  const t = input.student.testScores;
  if (t?.sat) out.push({ key: "t-sat", source: "test", group: "Экзамены", title: "SAT", detail: "", period: "", result: String(t.sat), link: "" });
  if (t?.ielts) out.push({ key: "t-ielts", source: "test", group: "Экзамены", title: "IELTS", detail: "", period: "", result: String(t.ielts), link: "" });
  return out;
}

/** Порядок разделов в PDF. */
export const GROUP_ORDER = ["Honors", "Activities", "Олимпиады и конкурсы", "Проекты", "Исследования", "Экзамены"];
