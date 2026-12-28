-- Откат migration-private-notes.sql. Все личные заметки удаляются.
drop table if exists public.private_notes;
notify pgrst, 'reload schema';
