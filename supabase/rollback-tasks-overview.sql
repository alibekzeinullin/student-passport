-- Откат migration-tasks-overview.sql: задачу снова видят только автор и исполнитель; скрытые практисы снова видны.
drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or assignee = auth.uid() or assignee is null));
drop function if exists public.sees_all_sat_tasks(uuid);
alter table public.staff_members drop column if exists sees_all_tasks;
alter table public.practices drop column if exists hidden;
notify pgrst, 'reload schema';
