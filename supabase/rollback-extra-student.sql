-- Откат migration-extra-student.sql
drop function if exists public.my_extra_lessons();
notify pgrst, 'reload schema';
