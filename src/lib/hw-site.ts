"use client";

import { createClient } from "@/lib/supabase/client";
import { friendly } from "@/lib/groups";
import type { ImportResult } from "@/lib/test-import";
import type { TopicRow } from "@/lib/results";
import { createTestFromImport } from "@/lib/tests";

/**
 * Домашки на сайте (SAT): онлайн-тест вида «homework» — без таймера и перерыва, решается дома.
 * Назначается группам со сроком и порогом «сдал»; попытка одна; правильные ответы ученик видит после срока.
 * Время решения копится через hw_tick, пока ученик активен на странице.
 */

function fail(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "PGRST202" || /hw_|my_homework|pass_pct|homework/i.test(error.message) && /does not exist|schema cache|could not find/i.test(error.message)) {
    throw new Error("В базе нет домашек на сайте — нужно применить supabase/migration-homework-site.sql");
  }
  throw new Error(friendly(error.message ?? ""));
}

// ---------- ученик ----------

export interface MyHomework {
  assignment_id: string;
  title: string;
  opens_at: string;
  closes_at: string | null;
  pass_pct: number | null;
  questions: number;
  section: "verbal" | "math" | null;
  tries: number;
  best_score: number | null;
  max_score: number | null;
  in_progress: boolean;
  /** сдана после срока */
  late?: boolean;
}

export async function loadMyHomework(): Promise<MyHomework[]> {
  const { data, error } = await createClient().rpc("my_homework");
  if (error) return [];
  return (data as MyHomework[]) ?? [];
}

export interface HwQuestion {
  id: string;
  n: number;
  kind: "choice" | "input";
  passage: string;
  stem: string;
  image: string;
  options: string[];
  section: "verbal" | "math";
  my: string | null;
  correct: boolean | null;
  key: string | null;
}

export interface HwView {
  title: string;
  description: string;
  opens_at: string;
  closes_at: string | null;
  pass_pct: number | null;
  after_deadline: boolean;
  tries: number;
  attempt_id: string | null;
  best: { score: number; max: number; finished_at: string; late?: boolean } | null;
  questions: HwQuestion[];
}

export async function loadHwView(assignmentId: string): Promise<HwView> {
  const { data, error } = await createClient().rpc("hw_view", { p_assignment: assignmentId });
  fail(error);
  return data as HwView;
}

export async function hwStart(assignmentId: string): Promise<string> {
  const { data, error } = await createClient().rpc("hw_start", { p_assignment: assignmentId });
  fail(error);
  return data as string;
}

export async function hwSave(attemptId: string, questionId: string, answer: string): Promise<boolean> {
  const { data, error } = await createClient().rpc("hw_save", { p_attempt: attemptId, p_question: questionId, p_answer: answer });
  fail(error);
  return Boolean(data);
}

export async function hwSubmit(attemptId: string): Promise<{ score: number; max: number }> {
  const { data, error } = await createClient().rpc("hw_submit", { p_attempt: attemptId });
  fail(error);
  return data as { score: number; max: number };
}

/** +sec к времени решения (страница шлёт раз в 15 с, пока ученик активен); ошибки не мешают решать */
export async function hwTick(attemptId: string, sec: number): Promise<void> {
  await createClient().rpc("hw_tick", { p_attempt: attemptId, p_sec: Math.round(sec) });
}

/** «23 мин», «1 ч 05 мин», «< 1 мин» */
export function fmtDuration(sec: number | null | undefined): string {
  if (sec == null) return "—";
  const m = Math.round(sec / 60);
  if (m < 1) return "< 1 мин";
  if (m < 60) return `${m} мин`;
  return `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, "0")} мин`;
}

// ---------- учитель ----------

export interface HwTestRow {
  id: string;
  title: string;
  created_at: string;
  assignments: { id: string; group_id: string; closes_at: string | null; pass_pct: number | null }[];
  questions: number;
}

export async function loadHomeworkTests(): Promise<HwTestRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("online_tests")
    .select("id, title, created_at, test_assignments(id, group_id, closes_at, pass_pct), test_sections(test_questions(count))")
    .eq("kind", "homework")
    .order("created_at", { ascending: false });
  fail(error);
  type Raw = {
    id: string;
    title: string;
    created_at: string;
    test_assignments: HwTestRow["assignments"];
    test_sections: { test_questions: { count: number }[] }[];
  };
  return ((data as unknown as Raw[]) ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    created_at: t.created_at,
    assignments: t.test_assignments ?? [],
    questions: (t.test_sections ?? []).reduce((s, x) => s + (x.test_questions?.[0]?.count ?? 0), 0),
  }));
}

/** Домашка из разобранного файла, никому не назначенная: все модули — в один список заданий. */
export async function createHomeworkTest(parsed: ImportResult, topics: TopicRow[], opts: { title: string; section: "verbal" | "math" }): Promise<string> {
  const questions = parsed.sections.flatMap((s) => s.questions);
  if (!questions.length) throw new Error("В домашке нет заданий");
  const one: ImportResult = {
    title: opts.title,
    warnings: [],
    sections: [{ title: "Задания", section: opts.section, minutes: 240, calculator: opts.section === "math", questions }],
  };
  const testId = await createTestFromImport(one, topics);
  const supabase = createClient();
  const { error } = await supabase.from("online_tests").update({ kind: "homework" }).eq("id", testId);
  if (error) {
    await supabase.from("online_tests").delete().eq("id", testId);
    fail(error);
  }
  return testId;
}

/** Создать домашку и сразу назначить группам. */
export async function createHomework(
  parsed: ImportResult,
  topics: TopicRow[],
  opts: { title: string; section: "verbal" | "math"; groupIds: string[]; closesAt: string; passPct: number },
): Promise<string> {
  const testId = await createHomeworkTest(parsed, topics, opts);
  await assignHomework(testId, opts.groupIds, opts.closesAt, opts.passPct);
  return testId;
}

export async function assignHomework(testId: string, groupIds: string[], closesAt: string, passPct: number) {
  if (!groupIds.length) throw new Error("Выберите хотя бы одну группу");
  const rows = groupIds.map((g) => ({
    test_id: testId,
    group_id: g,
    opens_at: new Date().toISOString(),
    closes_at: closesAt,
    gated: false,
    review_open: false,
    pass_pct: passPct,
  }));
  const { error } = await createClient().from("test_assignments").upsert(rows, { onConflict: "test_id,group_id" });
  fail(error);
}

export async function updateHomeworkAssignment(id: string, patch: { closes_at?: string; pass_pct?: number }) {
  const { error } = await createClient().from("test_assignments").update(patch.closes_at ? { ...patch, deadline_manual: true } : patch).eq("id", id);
  fail(error);
}

export async function deleteHomeworkAssignment(id: string) {
  const { error } = await createClient().from("test_assignments").delete().eq("id", id);
  fail(error);
}

export async function deleteHomework(testId: string) {
  const { error } = await createClient().from("online_tests").delete().eq("id", testId);
  fail(error);
}

export interface HwResultRow {
  assignment_id: string;
  group_id: string;
  group_name: string;
  closes_at: string | null;
  pass_pct: number | null;
  student_id: string;
  full_name: string;
  tries: number;
  best_score: number | null;
  max_score: number | null;
  last_at: string | null;
  in_progress: boolean;
  status: "done" | "partial" | "none" | "waiting";
  /** сколько решал: страница открыта и ученик активен, сек */
  active_sec: number | null;
  /** с «Начать» до «Сдать», сек */
  wall_sec: number | null;
  /** сдал после срока */
  late?: boolean;
}

export async function loadHwResults(testId: string): Promise<HwResultRow[]> {
  const { data, error } = await createClient().rpc("hw_results", { p_test: testId });
  fail(error);
  return (data as HwResultRow[]) ?? [];
}

export interface HwQuestionStat {
  question_id: string;
  n: number;
  stem: string;
  topic: string;
  correct: number;
  answered: number;
}

export async function loadHwQuestionStats(testId: string): Promise<HwQuestionStat[]> {
  const { data, error } = await createClient().rpc("hw_question_stats", { p_test: testId });
  fail(error);
  return (data as HwQuestionStat[]) ?? [];
}

/** Подсказка для отметок занятия: статус ДЗ по домашкам на сайте (срок — между прошлым и этим занятием). */
export async function loadHwMarksForLesson(lessonId: string): Promise<Map<string, { status: "done" | "partial" | "none"; titles: string }>> {
  const { data, error } = await createClient().rpc("hw_marks_for_lesson", { p_lesson: lessonId });
  if (error) return new Map();
  return new Map(((data as { student_id: string; status: "done" | "partial" | "none"; titles: string }[]) ?? []).map((r) => [r.student_id, r]));
}

/** «до пт, 12 дек., 18:00» по Астане */
export function fmtDeadline(iso: string | null): string {
  if (!iso) return "без срока";
  const d = new Date(iso);
  const day = d.toLocaleDateString("ru-RU", { timeZone: "Asia/Almaty", weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit" });
  return `${day}, ${time}`;
}

export const HW_STATUS_LABEL: Record<HwResultRow["status"], string> = {
  done: "сдал",
  partial: "ниже порога",
  none: "не сдал",
  waiting: "ещё не сдал",
};
