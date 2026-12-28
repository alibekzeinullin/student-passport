-- TODAY Scholars — SAT, 28 дек 2026:
-- 1) задачу видят только тот, кто её задал, и исполнитель; без исполнителя — вся команда раздела;
-- 2) процент домашки отдельно по Verbal и Math (sat_roster_stats);
-- 3) отчёты куратора об office hours и доп. занятиях: дата, тема, длительность, общая обратная связь.
-- Файл можно запускать повторно. Откат — rollback-staff-privacy.sql.

-- ---------- 1. Задачи ----------
drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or assignee = auth.uid() or assignee is null));
drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or assignee = auth.uid() or (assignee is null and public.is_head())))
  with check (public.can_see_task_board(board_id));
drop policy if exists staff_tasks_delete on public.staff_tasks;
create policy staff_tasks_delete on public.staff_tasks for delete to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or (assignee is null and public.is_head())));

-- ---------- 2. Домашка по предметам ----------
drop function if exists public.sat_roster_stats();
create function public.sat_roster_stats()
returns table(student_id uuid, lessons_marked integer, attendance_pct integer, homework_pct integer, words_avg numeric, homework_verbal_pct integer, homework_math_pct integer)
language sql stable security definer set search_path = public as $$
  with m as (
    select lm.*,
      case when l.title ~* 'math|мат' then 'math'
           when l.title ~* 'verbal|вербал|reading|writing|r&w|english|англ|grammar|граммат' then 'verbal' end as subject,
      case lm.homework when 'done' then 1 when 'partial' then 0.5 else 0 end as hw
    from public.lesson_marks lm
    join public.lessons l on l.id = lm.lesson_id and l.status = 'planned' and l.kind = 'lesson'
    join public.groups g on g.id = l.group_id and g.course_id = 'sat'
    where public.is_head() or public.is_sat_staff()
  )
  select m.student_id,
    count(*) filter (where m.attendance is not null)::integer,
    round(100.0 * count(*) filter (where m.attendance in ('present', 'late'))
          / nullif(count(*) filter (where m.attendance is not null), 0))::integer,
    round(100.0 * avg(m.hw) filter (where m.homework is not null))::integer,
    round(avg(m.words), 1),
    round(100.0 * avg(m.hw) filter (where m.homework is not null and m.subject = 'verbal'))::integer,
    round(100.0 * avg(m.hw) filter (where m.homework is not null and m.subject = 'math'))::integer
  from m
  group by m.student_id;
$$;
revoke all on function public.sat_roster_stats() from public, anon;
grant execute on function public.sat_roster_stats() to authenticated;

-- ---------- 3. Отчёты об office hours и доп. занятиях ----------
create table if not exists public.sat_session_reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('office_hours', 'extra')),
  held_on date not null,
  topic text not null check (length(trim(topic)) between 1 and 500),
  duration_min integer not null check (duration_min between 5 and 600),
  feedback text not null default '',
  group_id uuid references public.groups(id) on delete set null,
  student_ids uuid[] not null default '{}',
  extra_id uuid unique references public.sat_extra_requests(id) on delete set null,
  lesson_id uuid unique references public.lessons(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sat_session_reports_day_idx on public.sat_session_reports (held_on desc);
create index if not exists sat_session_reports_group_idx on public.sat_session_reports (group_id);

create or replace function public.sat_session_reports_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.created_by := case when auth.uid() is null then new.created_by else old.created_by end;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists sat_session_reports_touch on public.sat_session_reports;
create trigger sat_session_reports_touch before insert or update on public.sat_session_reports
  for each row execute function public.sat_session_reports_touch();

-- отчёт о доп. занятии сразу отмечает заявку «проведено» (одним действием, правами того, кто пишет отчёт)
create or replace function public.sat_session_reports_done()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.extra_id is not null then
    update public.sat_extra_requests set status = 'done' where id = new.extra_id and status <> 'done';
  end if;
  return null;
end;
$$;
drop trigger if exists sat_session_reports_done on public.sat_session_reports;
create trigger sat_session_reports_done after insert or update on public.sat_session_reports
  for each row execute function public.sat_session_reports_done();

alter table public.sat_session_reports enable row level security;
drop policy if exists sat_session_reports_select on public.sat_session_reports;
create policy sat_session_reports_select on public.sat_session_reports for select to authenticated using (public.is_sat_team());
drop policy if exists sat_session_reports_insert on public.sat_session_reports;
create policy sat_session_reports_insert on public.sat_session_reports for insert to authenticated
  with check (public.can_run_extra() and created_by = auth.uid());
drop policy if exists sat_session_reports_update on public.sat_session_reports;
create policy sat_session_reports_update on public.sat_session_reports for update to authenticated
  using (public.can_run_extra() and (created_by = auth.uid() or public.is_head()))
  with check (public.can_run_extra());
drop policy if exists sat_session_reports_delete on public.sat_session_reports;
create policy sat_session_reports_delete on public.sat_session_reports for delete to authenticated
  using (public.can_run_extra() and (created_by = auth.uid() or public.is_head()));
revoke all on public.sat_session_reports from anon;
grant select, insert, update, delete on public.sat_session_reports to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sat_session_reports') then
    alter publication supabase_realtime add table public.sat_session_reports;
  end if;
end $$;

notify pgrst, 'reload schema';
