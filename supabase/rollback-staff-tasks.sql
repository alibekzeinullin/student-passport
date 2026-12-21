-- Откат migration-staff-tasks.sql: задачи команды удаляются вместе с таблицей.

drop table if exists public.staff_tasks;
drop function if exists public.staff_tasks_touch();
drop function if exists public.is_team_member();

notify pgrst, 'reload schema';
