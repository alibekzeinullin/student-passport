-- Откат migration-task-boards.sql: доски удаляются, задачи остаются одним списком.

alter table public.staff_tasks drop column if exists board_id;
drop table if exists public.task_boards;

create or replace function public.staff_tasks_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.done_at := case when new.status = 'done' then coalesce(case when tg_op = 'UPDATE' then old.done_at end, now()) else null end;
  return new;
end;
$$;

drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated using (public.is_team_member()) with check (public.is_team_member());

notify pgrst, 'reload schema';
