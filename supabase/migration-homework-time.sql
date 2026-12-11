-- TODAY Scholars — SAT: домашки — одна попытка и время решения
-- Одна попытка на домашку (после «Сдать» новая не начинается). Время: test_attempts.active_sec — сколько ученик
-- действительно решал (страница открыта и он что-то делал; копится по 15 с через hw_tick), и «с начала до сдачи».
-- Файл можно запускать повторно. Откат — rollback-homework-time.sql.

alter table public.test_attempts add column if not exists active_sec integer not null default 0;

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
  if exists (select 1 from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is not null) then
    raise exception 'Домашка уже сдана — попытка одна';
  end if;
  select coalesce(max(try_no), 0) + 1 into v_try from public.test_attempts where test_id = a.test_id and student_id = v_student;
  if v_try > 99 then raise exception 'Слишком много попыток'; end if;
  insert into public.test_attempts (assignment_id, test_id, student_id, current_position, section_started_at, try_no)
  values (a.id, a.test_id, v_student, coalesce((select min(position) from public.test_sections where test_id = a.test_id), 1), now(), v_try)
  returning id into v_id;
  return v_id;
end;
$$;

-- Время решения: страница шлёт раз в 15 с, пока ученик активен (не больше 60 с за раз)
create or replace function public.hw_tick(p_attempt uuid, p_sec integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  update public.test_attempts t set active_sec = t.active_sec + least(greatest(coalesce(p_sec, 0), 0), 60)
  where t.id = p_attempt and t.finished_at is null
    and exists (select 1 from public.online_tests o where o.id = t.test_id and o.kind = 'homework');
end;
$$;
revoke execute on function public.hw_tick(uuid, integer) from public, anon;
grant execute on function public.hw_tick(uuid, integer) to authenticated;

drop function if exists public.hw_results(uuid);
create function public.hw_results(p_test uuid)
returns table (
  assignment_id uuid, group_id uuid, group_name text, closes_at timestamptz, pass_pct smallint,
  student_id uuid, full_name text, tries integer, best_score numeric, max_score numeric, last_at timestamptz, in_progress boolean, status text,
  active_sec integer, wall_sec integer
)
language sql stable security definer set search_path = public as $$
  select a.id, g.id, g.name, a.closes_at, a.pass_pct, s.id, trim(s.last_name || ' ' || s.first_name),
    coalesce(b.tries, 0), b.best, b.mx, b.last_at, coalesce(b.open, false),
    case
      when b.best is not null and b.mx > 0 and 100.0 * b.best / b.mx >= coalesce(a.pass_pct, 0) then 'done'
      when b.best is not null then 'partial'
      when a.closes_at is not null and now() > a.closes_at then 'none'
      else 'waiting'
    end,
    b.active_sec, b.wall_sec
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
           bool_or(x.finished_at is null) as open,
           (max(x.active_sec) filter (where x.finished_at is not null))::integer as active_sec,
           (max(extract(epoch from x.finished_at - x.started_at)) filter (where x.finished_at is not null))::integer as wall_sec
    from public.test_attempts x where x.assignment_id = a.id and x.student_id = s.id
  ) b on true
  where a.test_id = p_test and public.is_sat_team()
  order by g.name, s.last_name, s.first_name;
$$;
revoke execute on function public.hw_results(uuid) from public, anon;
grant execute on function public.hw_results(uuid) to authenticated;

notify pgrst, 'reload schema';
