/** Вкладки карточки ученика — одни и те же у ментора, ученика и родителя. Открытая вкладка живёт в адресе: ?tab=… */
export type StudentTab = "overview" | "meetings" | "study" | "future" | "portfolio" | "essays" | "reports" | "notes";

export const STUDENT_TABS: { id: StudentTab; label: string }[] = [
  { id: "overview", label: "Обзор" },
  { id: "meetings", label: "Встречи" },
  { id: "study", label: "Учёба" },
  { id: "future", label: "Будущее" },
  { id: "portfolio", label: "Портфолио" },
  { id: "essays", label: "Эссе" },
  { id: "reports", label: "Отчёты" },
  // личные заметки ментора — только у него
  { id: "notes", label: "Мои заметки" },
];

/** На какой вкладке лежит блок: по якорю из ссылки (в том числе из старых сообщений в Telegram). */
const ANCHOR_TAB: Record<string, StudentTab> = {
  "sec-profile": "overview",
  "sec-deadlines": "overview",
  "sec-homework": "overview",
  "sec-goals": "overview",
  "sec-journal": "meetings",
  "sec-academic": "study",
  "sec-books": "study",
  "sec-career": "future",
  "sec-skills": "future",
  "sec-vision": "future",
  "sec-activities": "portfolio",
  "sec-works": "portfolio",
  essays: "essays",
};

export function tabOfAnchor(hash: string): StudentTab | undefined {
  return ANCHOR_TAB[hash.replace(/^#/, "")];
}

/** Ссылка на блок карточки; без адреса страницы — работает и у ученика, и у ментора. */
export function blockHref(anchor: string): string {
  return `?tab=${ANCHOR_TAB[anchor] ?? "overview"}#${anchor}`;
}

export function parseTab(value: string | null): StudentTab | null {
  return STUDENT_TABS.some((t) => t.id === value) ? (value as StudentTab) : null;
}
