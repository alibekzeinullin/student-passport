-- TODAY Scholars — задачи SAT целиком видят только отмеченные руководители; старые практисы можно скрыть.
-- 1) staff_members.sees_all_tasks — кому видны все задачи досок SAT (включается отдельно, запросом к базе; на сайте не меняется).
--    Остальные, в том числе другие руководители, видят только свои: задал или исполняет. Менять чужую задачу флаг не даёт.
-- 2) practices.hidden — практис не показывается нигде на сайте, данные остаются.
-- Файл можно запускать повторно. Откат — rollback-tasks-overview.sql.

alter table public.staff_members add column if not exists sees_all_tasks boolean not null default false;

create or replace function public.sees_all_sat_tasks(p_board uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_members m where m.user_id = auth.uid() and m.active and m.sees_all_tasks)
     and exists (select 1 from public.task_boards b where b.id = p_board and b.section = 'sat');
$$;
revoke execute on function public.sees_all_sat_tasks(uuid) from public, anon;
grant execute on function public.sees_all_sat_tasks(uuid) to authenticated;

drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated
  using (public.can_see_task_board(board_id)
    and (created_by = auth.uid() or assignee = auth.uid() or assignee is null or public.sees_all_sat_tasks(board_id)));

alter table public.practices add column if not exists hidden boolean not null default false;

notify pgrst, 'reload schema';
