-- TODAY Scholars — доски задач менторства и SAT отдельно.
-- У доски есть раздел: 'sat' или 'mentoring'. Имеющиеся доски и задачи остаются в SAT, менторству создаётся доска «Менторство».
-- Команда SAT не видит и не меняет менторские доски и задачи на них; менторы и руководитель видят всё.
-- Правила «чужую задачу меняет только автор, исполнитель или руководитель» остаются. Файл можно запускать повторно. Откат — rollback-board-sections.sql.

alter table public.task_boards add column if not exists section text not null default 'sat';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'task_boards_section_check') then
    alter table public.task_boards add constraint task_boards_section_check check (section in ('sat', 'mentoring'));
  end if;
end $$;

-- одинаковые названия можно в разных разделах
drop index if exists public.task_boards_name_idx;
create unique index task_boards_name_idx on public.task_boards (section, lower(trim(name)));

insert into public.task_boards (name, section)
select 'Менторство', 'mentoring' where not exists (select 1 from public.task_boards where section = 'mentoring');

create or replace function public.can_see_task_section(p_section text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_head() or public.is_admin() or (p_section = 'sat' and public.is_active_staff());
$$;
create or replace function public.can_see_task_board(p_board uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.task_boards b where b.id = p_board and public.can_see_task_section(b.section));
$$;
revoke all on function public.can_see_task_section(text), public.can_see_task_board(uuid) from public, anon;
grant execute on function public.can_see_task_section(text), public.can_see_task_board(uuid) to authenticated;

drop policy if exists task_boards_select on public.task_boards;
create policy task_boards_select on public.task_boards for select to authenticated using (public.can_see_task_section(section));
drop policy if exists task_boards_insert on public.task_boards;
create policy task_boards_insert on public.task_boards for insert to authenticated
  with check (public.can_see_task_section(section) and created_by = auth.uid());
drop policy if exists task_boards_update on public.task_boards;
create policy task_boards_update on public.task_boards for update to authenticated
  using (public.can_see_task_section(section) and (created_by = auth.uid() or public.is_head()))
  with check (public.can_see_task_section(section) and (created_by = auth.uid() or public.is_head()));
drop policy if exists task_boards_delete on public.task_boards;
create policy task_boards_delete on public.task_boards for delete to authenticated
  using (public.can_see_task_section(section) and (created_by = auth.uid() or public.is_head()));

drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated using (public.can_see_task_board(board_id));
drop policy if exists staff_tasks_insert on public.staff_tasks;
create policy staff_tasks_insert on public.staff_tasks for insert to authenticated with check (public.can_see_task_board(board_id));
drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or assignee = auth.uid() or public.is_head()))
  with check (public.can_see_task_board(board_id));
drop policy if exists staff_tasks_delete on public.staff_tasks;
create policy staff_tasks_delete on public.staff_tasks for delete to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or public.is_head()));

notify pgrst, 'reload schema';
