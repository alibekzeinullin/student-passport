-- Откат: без временного хранилища для загрузки тестов через ИИ (файлы в нём удаляются)
drop policy if exists "ai_imports_insert" on storage.objects;
drop policy if exists "ai_imports_read" on storage.objects;
drop policy if exists "ai_imports_delete" on storage.objects;
delete from storage.objects where bucket_id = 'ai-imports';
delete from storage.buckets where id = 'ai-imports';
notify pgrst, 'reload schema';
