-- Откат migration-task-files.sql. Файлы (bucket task-files) удалите в Supabase → Storage.
drop policy if exists "task_files_read" on storage.objects;
drop policy if exists "task_files_insert" on storage.objects;
drop policy if exists "task_files_delete" on storage.objects;
drop table if exists public.staff_task_files;
notify pgrst, 'reload schema';
