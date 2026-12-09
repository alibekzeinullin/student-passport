-- TODAY Scholars — загрузка тестов через ИИ: временное хранилище для файлов (PDF, Word, картинки).
-- Сотрудник SAT кладёт файл в свою папку (id пользователя), сервер читает его ключом service_role,
-- отправляет ИИ и удаляет. Ученики сюда доступа не имеют.
-- Файл можно запускать повторно. Откат — rollback-ai-import.sql.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-imports', 'ai-imports', false, 33554432, null)
on conflict (id) do update set public = false, file_size_limit = 33554432;

drop policy if exists "ai_imports_insert" on storage.objects;
create policy "ai_imports_insert" on storage.objects for insert to authenticated
with check (
  bucket_id = 'ai-imports'
  and (storage.foldername(name))[1] = auth.uid()::text
  and (public.is_admin() or public.is_sat_team())
);
drop policy if exists "ai_imports_read" on storage.objects;
create policy "ai_imports_read" on storage.objects for select to authenticated
using (bucket_id = 'ai-imports' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ai_imports_delete" on storage.objects;
create policy "ai_imports_delete" on storage.objects for delete to authenticated
using (bucket_id = 'ai-imports' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';
