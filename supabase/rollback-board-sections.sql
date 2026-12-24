-- Откат migration-board-sections.sql: доски снова общие. Внимание: менторские доски и задачи станут видны команде SAT.
-- Доска SAT и менторства с одинаковым названием: к менторской добавляется « (менторство)».
-- Если потом снова применить миграцию, бывшие менторские доски окажутся в SAT — раздел им нужно вернуть вручную.

drop policy if exists task_boards_select on public.task_boards;
create policy task_boards_select on public.task_boards for select to authenticated using (public.is_team_member());
drop policy if exists task_boards_insert on public.task_boards;
create policy task_boards_insert on public.task_boards for insert to authenticated with check (public.is_team_member() and created_by = auth.uid());
drop policy if exists task_boards_update on public.task_boards;
create policy task_boards_update on public.task_boards for update to authenticated
  using (public.is_team_member() and (created_by = auth.uid() or public.is_head()))
  with check (public.is_team_member() and (created_by = auth.uid() or public.is_head()));
drop policy if exists task_boards_delete on public.task_boards;
create policy task_boards_delete on public.task_boards for delete to authenticated
  using (public.is_team_member() and (created_by = auth.uid() or public.is_head()));

drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated using (public.is_team_member());
drop policy if exists staff_tasks_insert on public.staff_tasks;
create policy staff_tasks_insert on public.staff_tasks for insert to authenticated with check (public.is_team_member());
drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated
  using (public.is_team_member() and (created_by = auth.uid() or assignee = auth.uid() or public.is_head()))
  with check (public.is_team_member());
drop policy if exists staff_tasks_delete on public.staff_tasks;
create policy staff_tasks_delete on public.staff_tasks for delete to authenticated
  using (public.is_team_member() and (created_by = auth.uid() or public.is_head()));

drop function if exists public.can_see_task_board(uuid);
drop function if exists public.can_see_task_section(text);

drop index if exists public.task_boards_name_idx;
update public.task_boards m set name = left(trim(m.name), 45) || ' (менторство)'
where m.section = 'mentoring' and exists (select 1 from public.task_boards s where s.section = 'sat' and lower(trim(s.name)) = lower(trim(m.name)));
create unique index task_boards_name_idx on public.task_boards (lower(trim(name)));
alter table public.task_boards drop column if exists section;

notify pgrst, 'reload schema';
