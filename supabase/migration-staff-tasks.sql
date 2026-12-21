-- TODAY Scholars — задачи команды (канбан): To do / In progress / Done.
-- Видят и ведут все сотрудники (руководитель, менторы, команда SAT). Ученики и родители — нет.
-- Кто задал (created_by) и когда — ставится сам. Удалить задачу может тот, кто её задал, или руководитель.
-- Файл можно запускать повторно. Откат — rollback-staff-tasks.sql.

create or replace function public.is_team_member()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_head() or public.is_admin() or public.is_active_staff();
$$;

create table if not exists public.staff_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 300),
  description text not null default '',
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  priority text not null default 'normal' check (priority in ('urgent', 'normal', 'low')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  assignee uuid references auth.users(id) on delete set null,
  due_on date,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_tasks_status_idx on public.staff_tasks (status, created_at desc);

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
drop trigger if exists staff_tasks_touch on public.staff_tasks;
create trigger staff_tasks_touch before insert or update on public.staff_tasks
  for each row execute function public.staff_tasks_touch();

alter table public.staff_tasks enable row level security;
drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated using (public.is_team_member());
drop policy if exists staff_tasks_insert on public.staff_tasks;
create policy staff_tasks_insert on public.staff_tasks for insert to authenticated with check (public.is_team_member());
drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated using (public.is_team_member()) with check (public.is_team_member());
drop policy if exists staff_tasks_delete on public.staff_tasks;
create policy staff_tasks_delete on public.staff_tasks for delete to authenticated
  using (public.is_team_member() and (created_by = auth.uid() or public.is_head()));
grant select, insert, update, delete on public.staff_tasks to authenticated;

-- живое обновление доски у всех, кто её открыл
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'staff_tasks') then
    alter publication supabase_realtime add table public.staff_tasks;
  end if;
end $$;

notify pgrst, 'reload schema';
