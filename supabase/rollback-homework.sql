-- Откат «Домашки менторства». Удаляет задания, сдачи и шаблоны (файлы в хранилище «homework» остаются — удалите вручную, если нужно).
drop function if exists public.get_homework_by_parent_token(text);
drop function if exists public.hw_mark_items(uuid, jsonb, date);
drop function if exists public.hw_assign(text, text, text, text, date, uuid[], uuid[]);
drop function if exists public.hw_set_student_group(uuid, uuid);
drop function if exists public.hw_save_group(uuid, text, boolean);
drop table if exists public.homework_items;
drop table if exists public.homework_assignments;
drop table if exists public.homework_templates;
drop function if exists public.enforce_homework_item_rights();
alter table public.meetings drop column if exists hw_completion;
drop policy if exists "homework_read" on storage.objects;
drop policy if exists "homework_insert" on storage.objects;
drop policy if exists "homework_delete" on storage.objects;
-- recalc_student_meeting_scores: верните версию из migration-meetings.sql (запустите этот файл заново)
notify pgrst, 'reload schema';
