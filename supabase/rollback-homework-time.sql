-- Откат migration-homework-time.sql: снова перерешивание и без времени.

drop function if exists public.hw_tick(uuid, integer);
create or replace function public.hw_start(p_assignment uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.current_user_student_id(); a record; v_id uuid; v_try integer;
begin
  if not public.hw_assignment_ok(p_assignment) then raise exception 'Домашка не найдена'; end if;
  select * into a from public.test_assignments where id = p_assignment;
  select id into v_id from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is null order by try_no desc limit 1;
  if v_id is not null then return v_id; end if;
  if now() < a.opens_at then raise exception 'Домашка ещё не открыта'; end if;
  if a.closes_at is not null and now() > a.closes_at then raise exception 'Срок сдачи прошёл'; end if;
  select coalesce(max(try_no), 0) + 1 into v_try from public.test_attempts where test_id = a.test_id and student_id = v_student;
  if v_try > 99 then raise exception 'Слишком много попыток'; end if;
  insert into public.test_attempts (assignment_id, test_id, student_id, current_position, section_started_at, try_no)
  values (a.id, a.test_id, v_student, coalesce((select min(position) from public.test_sections where test_id = a.test_id), 1), now(), v_try)
  returning id into v_id;
  return v_id;
end;
$$;

drop function if exists public.hw_results(uuid);
create function public.hw_results(p_test uuid)
returns table (
  assignment_id uuid, group_id uuid, group_name text, closes_at timestamptz, pass_pct smallint,
  student_id uuid, full_name text, tries integer, best_score numeric, max_score numeric, last_at timestamptz, in_progress boolean, status text
)
language sql stable security definer set search_path = public as $$
  select a.id, g.id, g.name, a.closes_at, a.pass_pct, s.id, trim(s.last_name || ' ' || s.first_name),
    coalesce(b.tries, 0), b.best, b.mx, b.last_at, coalesce(b.open, false),
    case
      when b.best is not null and b.mx > 0 and 100.0 * b.best / b.mx >= coalesce(a.pass_pct, 0) then 'done'
      when b.best is not null then 'partial'
      when a.closes_at is not null and now() > a.closes_at then 'none'
      else 'waiting'
    end
  from public.test_assignments a
  join public.online_tests t on t.id = a.test_id and t.kind = 'homework'
  join public.groups g on g.id = a.group_id
  join public.enrollments e on e.group_id = a.group_id and e.ends_on is null and e.course_id = 'sat'
  join public.students s on s.id = e.student_id
  left join lateral (
    select count(*) filter (where x.finished_at is not null)::integer as tries,
           max(x.score) filter (where x.finished_at is not null) as best,
           max(x.max_score) filter (where x.finished_at is not null) as mx,
           max(x.finished_at) as last_at,
           bool_or(x.finished_at is null) as open
    from public.test_attempts x where x.assignment_id = a.id and x.student_id = s.id
  ) b on true
  where a.test_id = p_test and public.is_sat_team()
  order by g.name, s.last_name, s.first_name;
$$;
revoke execute on function public.hw_results(uuid) from public, anon;
grant execute on function public.hw_results(uuid) to authenticated;
alter table public.test_attempts drop column if exists active_sec;

notify pgrst, 'reload schema';
