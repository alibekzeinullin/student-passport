-- Откат 5-балльной оценки домашки: функции вернутся из migration-homework.sql (запустите его заново после этого файла).
alter table public.homework_items drop column if exists quality;
alter table public.meetings drop column if exists hw_amount;
alter table public.meetings drop column if exists hw_quality5;
drop function if exists public.get_homework_by_parent_token(text);
notify pgrst, 'reload schema';
