-- Откат SAT этапа 10
drop function if exists public.set_student_entrance(uuid, date, text, text);
alter table public.students drop column if exists entrance_result;
notify pgrst, 'reload schema';
