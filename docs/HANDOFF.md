# Памятка — общее (TODAY Scholars, todayscholars.app)

Обновлено: 23 декабря 2026. Здесь нет имён учеников, паролей и ключей — их в репозиторий не кладём никогда.

Сайт программы TODAY Scholars (старое название «Digital Passport» убрано везде). Владелец — Алибек.
Общение — на русском, коротко и по делу. Две части, у каждой своя памятка и лучше свой чат:
- менторство → `docs/HANDOFF-MENTORING.md`
- SAT → `docs/HANDOFF-SAT.md`

В новом чате: «прочитай docs/HANDOFF.md и docs/HANDOFF-<часть>.md».

## 1. Роли

- Ментор = `profiles.role = 'admin'` (`is_admin()`); руководитель — `staff_roles.role = 'head'`.
- SAT: `sat_teacher`, `sat_senior_teacher`, `sat_curator` (таблица `staff_roles`), привязка к группам — `group_staff`
  (teacher с subject `verbal`/`math`, или curator).
- Ученик видит только своё; ответы к тестам и внутренние заметки — никогда; заметки office hours — только команда.
- Менторство и SAT разделены: у досок «Задач» есть раздел (`task_boards.section`; менторские доски и задачи команда SAT не получает и
  через API), «Аккаунты» — только ученики своего раздела (на двух курсах — в обоих; на паузе и ушедшие — по кнопке). Раздел берётся из
  `inSatSection`. Новых учеников SAT создают в «Группах», в «Аккаунтах» — только менторских.

## 2. Как работаем (обязательно)

1. Код — в ветке → локальные e2e (`tests/e2e`, см. `tests/e2e/README.md`) → коммит.
2. Перед любым изменением рабочей базы — резервная копия: `gh workflow run db-backup.yml --ref main`, дождаться success.
3. Перед каждым `apply_migration` — коротко сказать владельцу, что меняется, и получить подтверждение.
4. Миграция → merge в `main` → push → Vercel сам выкладывает; ждать статус коммита
   (`gh api repos/alibekzeinullin/student-passport/commits/$sha/status`).
5. Каждая миграция — `supabase/migration-*.sql` + `rollback-*.sql`, повторно запускаемая; добавить в ORDER
   в `scripts/build-setup-sql.mjs` и пересобрать `supabase/setup-all.sql` (`node scripts/build-setup-sql.mjs`).
6. Данные с личной информацией (импорт учеников) — НЕ в git и НЕ через `apply_migration`. Для больших SQL —
   workflow `db-import.yml` (SQL передаётся при запуске как gzip+base64 + sha256, в репозитории его нет).
   Пароли — только bcrypt-хэши в SQL; открытые пароли — только владельцу.
7. Не менять пароли реальных сотрудников. Пароль БД и токен Telegram-бота в чат не пишутся
   (секреты ставит владелец: GitHub secrets, Vercel).
8. Next.js 16 — см. `AGENTS.md` (читать доки в `node_modules/next/dist/docs/`).
9. Коммиты заканчиваются строками Co-Authored-By / Claude-Session (их подсказывает система).

Проект Supabase: `oszwxkdxvxqsrsurhvij`. Репозиторий: `alibekzeinullin/student-passport`.

## 3. Локальная проверка — подводные камни

- Локальное окружение (Postgres, прокси, GoTrue, PostgREST) часто сбрасывается: поднять заново по README e2e.
- Сборка для e2e — только с `tests/e2e/next.env` (иначе в клиент попадёт адрес рабочего Supabase и вход «висит»).
- Тестам нужен `NO_PROXY` из `env.sh` (иначе запросы уходят в системный прокси).
- Порядок: `reset.sh` → `e2e_sat1..12` по очереди (каждый строит на данных предыдущего) → `e2e_homework`,
  `e2e_opportunity_limit`, `e2e_mentoring2`, `e2e_left_students`, `e2e_ai_import`, `e2e_meeting_report`, `e2e_sat_homework`, `e2e_student_home`, `e2e_practice_edit`, `e2e_student_preview`, `e2e_staff_preview`, `e2e_curator_marks`, `e2e_extra_student`, `e2e_results_tabs`, `e2e_lessons_events`, `e2e_tasks`, `e2e_staff_ux`, `e2e_attendance_hw`, `e2e_results_ux`, `e2e_career`, `e2e_student_tabs`, `e2e_demo`, `e2e_notes`, `e2e_sat_links`, `e2e_slow_network`, `e2e_staff_privacy` (сразу после sat1–12: дальше другие тесты меняют вход куратора), `e2e_task_photos`, `e2e_phone_results`.
- «Месячные» тесты починены 21 дек 2026: `e2e_plan` ставит часы браузера на 15.11.2026 (`ctx.clock.set_fixed_time`,
  месяц на сайте считается в браузере); в `e2e_essays_done` даты только относительные (`now() - interval`);
  `e2e_reports` уже считал месяцы от текущей даты. `e2e_sat10`: инфосессия проверяется через `.first`.
  Правило: в тестах не писать конкретные даты — только относительно сегодня или с фиксированными часами браузера.

## 4. Общие задачи

- Возвраты при уходе ученика — может касаться обеих частей (подробности в памятке той части, для которой решат делать).
- Задачи (общие для обеих частей): фото и скрины — `staff_task_files` + закрытое хранилище `task-files` (`migration-task-files.sql`), доступ как к самой задаче;
  на карточке «Копировать» (название и подробности), текст выделяется мышью, перетаскивать — за остальную карточку.
