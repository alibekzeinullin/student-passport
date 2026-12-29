// Собирает supabase/setup-all.sql из всех миграций в правильном порядке.
// Запуск: node scripts/build-setup-sql.mjs
import { readFileSync, writeFileSync } from "node:fs";

const ORDER = [
  "schema.sql",
  "migration-monthly-vision.sql",
  "migration-delete-student.sql",
  "migration-security.sql",
  "migration-meetings.sql",
  "migration-platform.sql",
  "migration-pause.sql",
  "migration-attendance.sql",
  "migration-schedule.sql",
  "migration-avatars.sql",
  "migration-student-edit.sql",
  "migration-activity.sql",
  "migration-workflow.sql",
  "migration-achievements.sql",
  "migration-feed.sql",
  "migration-works.sql",
  "migration-summer.sql",
  "migration-books.sql",
  "migration-sat-1.sql",
  "migration-sat-2.sql",
  "migration-sat-3.sql",
  "migration-sat-4.sql",
  "migration-sat-4b.sql",
  "migration-sat-5.sql",
  "migration-sat-6.sql",
  "migration-sat-6b.sql",
  "migration-mentoring-goals.sql",
  "migration-sat-7.sql",
  "migration-sat-8.sql",
  "migration-sat-9.sql",
  "migration-sat-10.sql",
  "migration-sat-11.sql",
  "migration-sat-12.sql",
  "migration-parent-reports.sql",
  "migration-program-plan.sql",
  "migration-pinned.sql",
  "migration-mentor-reminders.sql",
  "migration-parent-essays.sql",
  "migration-homework.sql",
  "migration-opportunity-limit.sql",
  "migration-homework-2.sql",
  "migration-sat-13.sql",
  "migration-last-seen.sql",
  "migration-ai-import.sql",
  "migration-meeting-reports.sql",
  "migration-links-groups.sql",
  "migration-words.sql",
  "migration-homework-site.sql",
  "migration-class-label.sql",
  "migration-homework-time.sql",
  "migration-sat-feedback.sql",
  "migration-practice-edit.sql",
  "migration-student-preview.sql",
  "migration-staff-preview.sql",
  "migration-extra-student.sql",
  "migration-results-tabs.sql",
  "migration-partial-transfer.sql",
  "migration-words-zero.sql",
  "migration-student-preview-sub.sql",
  "migration-no-mark-window.sql",
  "migration-sat-staff-mark.sql",
  "migration-mock-auto.sql",
  "migration-staff-tasks.sql",
  "migration-lessons-horizon.sql",
  "migration-career.sql",
  "migration-academic-to-honors.sql",
  "migration-late-min.sql",
  "migration-task-boards.sql",
  "migration-board-sections.sql",
  "migration-demo-student.sql",
  "migration-review-auto.sql",
  "migration-staff-privacy.sql",
  "migration-private-notes.sql",
  "migration-task-files.sql",
  "migration-tasks-overview.sql",
];

const header = `-- TODAY Scholars — ВСЯ база одним файлом
-- Supabase → SQL Editor → New query → вставьте весь файл → Run.
-- Безопасно запускать повторно: недостающее добавится, данные не удаляются.
-- Файл собирается автоматически (scripts/build-setup-sql.mjs) — не правьте вручную.
`;

const parts = ORDER.map((name) => {
  const sql = readFileSync(new URL(`../supabase/${name}`, import.meta.url), "utf8").trimEnd();
  return `\n-- ════════════════════════════════════════════════════════════\n-- ${name}\n-- ════════════════════════════════════════════════════════════\n\n${sql}\n`;
});

writeFileSync(new URL("../supabase/setup-all.sql", import.meta.url), header + parts.join(""));
console.log(`setup-all.sql: ${ORDER.length} файлов`);
