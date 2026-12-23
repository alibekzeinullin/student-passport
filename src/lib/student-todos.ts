import type { StudentProfile } from "@/lib/types";
import type { Deadline } from "@/lib/deadlines";
import { daysLeft, formatDaysLeft, formatDueDate } from "@/lib/deadlines";
import type { Meeting } from "@/lib/meetings";
import type { EssaySubmission } from "@/lib/essays";
import type { StudentWork } from "@/lib/works";
import { blockHref } from "@/lib/student-tabs";

/** Задание домашки — сколько нужно для списка «Что не сделано». */
export interface TodoHomework {
  id: string;
  title: string;
  due_date: string | null;
  status: string;
  mentor_mark: string | null;
  carry_count: number;
}

export type TodoSeverity = "high" | "medium" | "low";

export interface StudentTodo {
  key: string;
  severity: TodoSeverity;
  text: string;
  /** Якорь на странице (#sec-…) или ссылка */
  href: string;
}

export function buildStudentTodos(
  student: StudentProfile,
  deadlines: Deadline[],
  meetings: Meeting[],
  _today = new Date(),
  essays: EssaySubmission[] | null = null,
  works: StudentWork[] | null = null,
  homework: TodoHomework[] | null = null,
): StudentTodo[] {
  const todos: StudentTodo[] = [];
  const push = (key: string, severity: TodoSeverity, text: string, href: string) =>
    todos.push({ key, severity, text, href });

  // Дедлайны
  for (const d of deadlines) {
    if (d.status !== "planned") continue;
    const left = daysLeft(d.dueDate);
    if (left < 0) push(`over-${d.id}`, "high", `Дедлайн прошёл: ${d.title} — отметь, подал ли ты заявку`, blockHref("sec-deadlines"));
    else if (left <= 3) push(`hot-${d.id}`, "high", `${left === 0 ? "Сегодня" : `Через ${formatDaysLeft(left)}`} дедлайн: ${d.title}`, blockHref("sec-deadlines"));
    else if (left <= 7) push(`soon-${d.id}`, "medium", `Через ${formatDaysLeft(left)}: ${d.title} (${formatDueDate(d.dueDate)})`, blockHref("sec-deadlines"));
  }

  // Домашка: задания с сайта; если их ещё нет — текст домашки с последней индивидуальной встречи
  if (homework && homework.length) {
    for (const h of homework) {
      if (h.mentor_mark === "done") continue;
      const sent = h.status === "done";
      const left = h.due_date ? daysLeft(h.due_date) : null;
      if (h.carry_count >= 2) push(`hw-${h.id}`, "high", `Задание переносится уже ${h.carry_count} раза: ${h.title}`, blockHref("sec-homework"));
      else if (!sent && left !== null && left < 0) push(`hw-${h.id}`, "high", `Просрочена домашка: ${h.title}`, blockHref("sec-homework"));
      else if (!sent && left !== null && left <= 3) push(`hw-${h.id}`, "medium", `Домашка ${left === 0 ? "на сегодня" : `до ${formatDueDate(h.due_date as string)}`}: ${h.title}`, blockHref("sec-homework"));
      else if (!sent) push(`hw-${h.id}`, h.carry_count ? "medium" : "low", `Домашка${h.carry_count ? " (перенесено)" : ""}: ${h.title}`, blockHref("sec-homework"));
    }
  } else {
    const lastInd = [...meetings]
      .filter((m) => m.format === "individual")
      .sort((a, b) => b.meetingDate.localeCompare(a.meetingDate))[0];
    if (lastInd?.homework.trim()) {
      push("homework", "medium", `Домашка к следующей встрече: ${lastInd.homework.trim().split("\n")[0]}`, blockHref("sec-journal"));
    }
  }

  // Эссе: последняя версия по каждой теме
  if (essays) {
    const latest = new Map<string, EssaySubmission>();
    for (const e of essays) {
      const cur = latest.get(e.topicId);
      if (!cur || e.version > cur.version) latest.set(e.topicId, e);
    }
    const accepted = new Set(essays.filter((e) => e.status === "accepted").map((e) => e.topicId));
    const revision = [...latest.values()].filter((e) => e.status === "revision" && !accepted.has(e.topicId));
    const drafts = [...latest.values()].filter((e) => e.status === "draft");
    if (revision.length) {
      push("essay-rev", "medium", `Эссе вернули на доработку (${revision.length}) — посмотри комментарий ментора`, blockHref("essays"));
    }
    if (drafts.length) {
      push("essay-draft", "low", `Есть недописанный черновик эссе (${drafts.length}) — допиши и сдай`, blockHref("essays"));
    }
    if (essays.length === 0) {
      push("essay-start", "low", "Напиши первое эссе из 100 тем", blockHref("essays"));
    }
  }

  // Проекты и исследования: просроченный или близкий этап
  for (const w of works ?? []) {
    if (w.status === "done" || w.status === "paused") continue;
    const cur = w.stages.find((st) => !st.done);
    if (!cur?.due) continue;
    const left = daysLeft(cur.due);
    if (left < 0) push(`work-${w.id}`, "high", `«${w.title}»: срок этапа «${cur.title}» прошёл`, blockHref("sec-works"));
    else if (left <= 7) push(`work-${w.id}`, "medium", `«${w.title}»: этап «${cur.title}» — до ${formatDueDate(cur.due)}`, blockHref("sec-works"));
  }

  // Незаполненные разделы
  if (!student.avatarUrl) push("avatar", "low", "Добавь фото в профиль", blockHref("sec-profile"));
  if (deadlines.filter((d) => d.status === "planned" && daysLeft(d.dueDate) >= 0).length === 0) {
    push("no-deadlines", "low", "Выбери олимпиаду или конкурс в ленте возможностей", "/opportunities");
  }
  // Профиль: цели на год, внеклассная активность и достижения, проекты и портфолио
  const vm = student.visionMap;
  const goals = [...(vm?.futureAcademicGoals ?? []), ...(vm?.futureOtherGoals ?? [])].filter((g) => g.text?.trim());
  if (goals.length === 0) {
    push("goals", "medium", "Нет целей на год — впиши хотя бы 3 цели в Vision Map (учёба и не только)", blockHref("sec-vision"));
  } else if (goals.length < 3) {
    push("goals", "low", `Целей на год пока ${goals.length} — добавь ещё, чтобы было хотя бы 3`, blockHref("sec-vision"));
  }
  if ((student.portfolio ?? []).length === 0) {
    push("activities", "medium", "Нет внеклассной активности и достижений — добавь олимпиады, конкурсы, кружки, спорт, награды", blockHref("sec-activities"));
  }
  if (student.projects.length === 0) {
    push("projects", "medium", "Нет проектов и портфолио — добавь свой проект или исследование", blockHref("sec-works"));
  } else if (works && works.length > 0 && works.every((w) => w.links.length === 0)) {
    push("portfolio", "low", "Добавь в проект ссылку на результат (фото, презентация, Drive) — это твоё портфолио", blockHref("sec-works"));
  }
  if (!student.books.some((b) => b.status === "Читаю" || b.status === "Прочитано")) {
    push("books", "low", "Выбери книгу из рекомендаций и отметь «Читаю»", blockHref("sec-books"));
  }
  if (student.skills.length > 0 && student.skills.every((s) => s.status === "К освоению")) {
    push("skills", "low", "Отметь, какие навыки ты уже начал прокачивать", blockHref("sec-skills"));
  }

  const order: Record<TodoSeverity, number> = { high: 0, medium: 1, low: 2 };
  return todos.sort((a, b) => order[a.severity] - order[b.severity]);
}
