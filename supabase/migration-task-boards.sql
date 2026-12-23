-- TODAY Scholars — доски задач и защита чужих задач.
-- Доски создаёт любой сотрудник; переименовать или удалить (только пустую) — кто создал или руководитель.
-- Задачу меняет и удаляет тот, кто её задал, или руководитель; исполнитель может только двигать её по колонкам.
-- Имеющиеся задачи переходят на доску «Сайт». Файл можно запускать повторно. Откат — rollback-task-boards.sql.

create table if not exists public.task_boards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists task_boards_name_idx on public.task_boards (lower(trim(name)));

insert into public.task_boards (name, created_at)
select v.name, now() + v.n * interval '1 second' from (values ('Общая', 0), ('Сайт', 1)) v(name, n)
where not exists (select 1 from public.task_boards);

alter table public.staff_tasks add column if not exists board_id uuid references public.task_boards(id) on delete restrict;
create index if not exists staff_tasks_board_idx on public.staff_tasks (board_id);

create or replace function public.staff_tasks_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
    new.board_id := coalesce(new.board_id, (select b.id from public.task_boards b order by b.created_at limit 1));
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    -- исполнитель меняет только колонку; auth.uid() пуст у служебных запросов
    if auth.uid() is not null and old.created_by is distinct from auth.uid() and not public.is_head()
       and (new.title, new.description, new.priority, new.assignee, new.due_on, new.board_id)
           is distinct from (old.title, old.description, old.priority, old.assignee, old.due_on, old.board_id) then
      raise exception 'Изменить задачу может тот, кто её задал, или руководитель';
    end if;
  end if;
  new.updated_at := now();
  new.done_at := case when new.status = 'done' then coalesce(case when tg_op = 'UPDATE' then old.done_at end, now()) else null end;
  return new;
end;
$$;

update public.staff_tasks set board_id = coalesce(
    (select id from public.task_boards where lower(trim(name)) = 'сайт'),
    (select id from public.task_boards order by created_at limit 1))
where board_id is null;
alter table public.staff_tasks alter column board_id set not null;

drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated
  using (public.is_team_member() and (created_by = auth.uid() or assignee = auth.uid() or public.is_head()))
  with check (public.is_team_member());

alter table public.task_boards enable row level security;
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
revoke all on public.task_boards from anon;
grant select, insert, update, delete on public.task_boards to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_boards') then
    alter publication supabase_realtime add table public.task_boards;
  end if;
end $$;

notify pgrst, 'reload schema';
