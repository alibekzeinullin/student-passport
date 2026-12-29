-- TODAY Scholars — фото и скриншоты к задачам команды.
-- Видит и добавляет тот, кто видит саму задачу (правила staff_tasks); удаляет — кто прикрепил или автор задачи.
-- Файл можно запускать повторно. Откат — rollback-task-files.sql.

create table if not exists public.staff_task_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.staff_tasks (id) on delete cascade,
  path text not null unique,
  name text not null default '',
  size_bytes integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists staff_task_files_task_idx on public.staff_task_files (task_id);
alter table public.staff_task_files enable row level security;
-- подзапрос к staff_tasks сам проходит через её правила видимости
drop policy if exists staff_task_files_select on public.staff_task_files;
create policy staff_task_files_select on public.staff_task_files for select to authenticated
  using (exists (select 1 from public.staff_tasks t where t.id = task_id));
drop policy if exists staff_task_files_insert on public.staff_task_files;
create policy staff_task_files_insert on public.staff_task_files for insert to authenticated
  with check (created_by = auth.uid() and split_part(path, '/', 1) = task_id::text and exists (select 1 from public.staff_tasks t where t.id = task_id));
drop policy if exists staff_task_files_delete on public.staff_task_files;
create policy staff_task_files_delete on public.staff_task_files for delete to authenticated
  using (exists (select 1 from public.staff_tasks t where t.id = task_id and (staff_task_files.created_by = auth.uid() or t.created_by = auth.uid())));
revoke all on public.staff_task_files from anon, authenticated;
grant select, insert, delete on public.staff_task_files to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-files', 'task-files', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "task_files_read" on storage.objects;
create policy "task_files_read" on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and exists (select 1 from public.staff_tasks t where t.id::text = (storage.foldername(name))[1]));
drop policy if exists "task_files_insert" on storage.objects;
create policy "task_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and exists (select 1 from public.staff_tasks t where t.id::text = (storage.foldername(name))[1]));
drop policy if exists "task_files_delete" on storage.objects;
create policy "task_files_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and exists (
    select 1 from public.staff_tasks t where t.id::text = (storage.foldername(objects.name))[1]
      and (t.created_by = auth.uid() or not exists (select 1 from public.staff_task_files f where f.path = objects.name and f.created_by is distinct from auth.uid()))));

notify pgrst, 'reload schema';
