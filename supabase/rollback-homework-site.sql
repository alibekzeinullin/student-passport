-- Откат: без домашек на сайте (домашки, их попытки и ответы удаляются)
delete from public.online_tests where kind = 'homework';
drop function if exists public.hw_marks_for_lesson(uuid);
drop function if exists public.hw_question_stats(uuid);
drop function if exists public.hw_results(uuid);
drop function if exists public.my_homework();
drop function if exists public.hw_submit(uuid);
drop function if exists public.hw_save(uuid, uuid, text);
drop function if exists public.hw_view(uuid);
drop function if exists public.hw_start(uuid);
drop function if exists public.hw_assignment_ok(uuid);
alter table public.test_assignments drop column if exists pass_pct;
delete from public.test_attempts where try_no > 2;
alter table public.test_attempts drop constraint if exists test_attempts_try_no_check;
alter table public.test_attempts add constraint test_attempts_try_no_check check (try_no between 1 and 2);
alter table public.online_tests drop constraint if exists online_tests_kind_check;
alter table public.online_tests add constraint online_tests_kind_check check (kind in ('full_mock', 'partial_mock', 'practice'));

drop function if exists public.my_tests();
create function public.my_tests()
returns table (
  assignment_id uuid, test_id uuid, title text, description text, opens_at timestamptz, closes_at timestamptz,
  sections integer, questions integer, total_minutes integer,
  attempt_id uuid, started_at timestamptz, finished_at timestamptz, score numeric, max_score numeric, review_open boolean,
  gated boolean, allowed boolean, code_active boolean,
  kind text, retake_id uuid, retake_finished_at timestamptz, retake_score numeric
)
language sql stable security definer set search_path = public as $$
  select a.id, t.id, t.title, t.description, a.opens_at, a.closes_at,
    (select count(*) from public.test_sections s where s.test_id = t.id)::integer,
    (select count(*) from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.id)::integer,
    (select coalesce(sum(s.minutes), 0) from public.test_sections s where s.test_id = t.id)::integer,
    at.id, at.started_at, at.finished_at, at.score, at.max_score, a.review_open,
    a.gated,
    exists (select 1 from public.test_allowed x where x.assignment_id = a.id and x.student_id = e.student_id),
    (a.access_code is not null and a.code_until > now()),
    t.kind, rt.id, rt.finished_at, rt.score
  from public.test_assignments a
  join public.online_tests t on t.id = a.test_id
  join public.enrollments e on e.group_id = a.group_id and e.ends_on is null and e.student_id = public.current_user_student_id()
  left join public.test_attempts at on at.test_id = t.id and at.student_id = e.student_id and at.try_no = 1
  left join public.test_attempts rt on rt.test_id = t.id and rt.student_id = e.student_id and rt.try_no = 2
  where a.opens_at <= now() + interval '14 days'
  order by a.opens_at desc;
$$;
revoke execute on function public.my_tests() from public, anon;
grant execute on function public.my_tests() to authenticated;

create or replace function public.sat_attention()
returns table (kind text, group_id uuid, group_name text, ref_id uuid, ref_date date, student_id uuid, student_name text, detail text)
language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Almaty')::date;
begin
  if not (public.is_admin() or public.is_head() or public.is_sat_staff()) then return; end if;

  -- Прошедшие занятия без посещаемости (за 14 дней)
  return query
  select 'unmarked'::text, l.group_id, g.name, l.id, l.lesson_date, null::uuid, null::text,
         (coalesce(nullif(l.title, ''), 'Занятие') || ', ' || to_char(l.starts_at, 'HH24:MI'))::text
  from public.lessons l join public.groups g on g.id = l.group_id
  where l.group_id in (select public.my_sat_groups())
    and l.kind = 'lesson' and l.status = 'planned'
    and l.lesson_date between v_today - 14 and v_today
    and (l.lesson_date < v_today or l.starts_at + make_interval(mins => l.duration_min) < (now() at time zone 'Asia/Almaty')::time)
    and not exists (select 1 from public.lesson_marks m where m.lesson_id = l.id and m.attendance is not null)
  order by l.lesson_date, l.starts_at;

  -- Предстоящие office hours: кто ещё не отметил «Прочитал»
  return query
  select 'oh_unread'::text, l.group_id, g.name, l.id, l.lesson_date, null::uuid, null::text,
         string_agg(trim(s.last_name || ' ' || s.first_name), ', ' order by s.last_name)::text
  from public.lessons l
  join public.groups g on g.id = l.group_id
  join public.enrollments e on e.group_id = l.group_id and e.ends_on is null
  join public.students s on s.id = e.student_id
  where l.group_id in (select public.my_sat_groups())
    and l.kind = 'office_hours' and l.status = 'planned'
    and l.lesson_date between v_today and v_today + 7
    and (l.student_ids is null or s.id = any (l.student_ids))
    and not exists (select 1 from public.lesson_acks k where k.lesson_id = l.id and k.student_id = s.id)
  group by l.id, l.group_id, g.name, l.lesson_date
  order by l.lesson_date;

  -- Тесты: сдали, а разбор не открыт и в моки не перенесено
  return query
  select 'test_review'::text, a.group_id, g.name, t.id, (min(at.finished_at) at time zone 'Asia/Almaty')::date, null::uuid, null::text,
         (t.title || ' — сдали ' || count(at.id))::text
  from public.test_assignments a
  join public.online_tests t on t.id = a.test_id
  join public.groups g on g.id = a.group_id
  join public.test_attempts at on at.assignment_id = a.id and at.finished_at is not null
  where a.group_id in (select public.my_sat_groups())
    and not a.review_open
    and not exists (select 1 from public.mocks m where m.title = t.title || ' (онлайн)')
  group by a.id, a.group_id, g.name, t.id, t.title;

  -- Ученики в зоне риска
  return query
  with my as (
    select e.student_id, e.group_id, g.name as group_name, e.target_score, e.sat_date,
           trim(s.last_name || ' ' || s.first_name) as full_name
    from public.enrollments e
    join public.groups g on g.id = e.group_id
    join public.students s on s.id = e.student_id
    where e.ends_on is null and e.group_id in (select public.my_sat_groups())
  ),
  last2 as (
    select my.student_id, array_agg(x.attendance order by x.lesson_date desc) as att
    from my
    cross join lateral (
      select m.attendance, l.lesson_date from public.lesson_marks m join public.lessons l on l.id = m.lesson_id
      where m.student_id = my.student_id and l.group_id = my.group_id and m.attendance is not null and l.kind = 'lesson'
      order by l.lesson_date desc, l.starts_at desc limit 2
    ) x
    group by my.student_id
  ),
  mocks2 as (
    select my.student_id, array_agg(x.total order by x.sort_key desc) as totals
    from my
    cross join lateral (
      select r.total, coalesce(m.mock_date::timestamptz, m.created_at) as sort_key from public.mock_results r join public.mocks m on m.id = r.mock_id
      where r.student_id = my.student_id and r.total is not null
      order by coalesce(m.mock_date::timestamptz, m.created_at) desc limit 2
    ) x
    group by my.student_id
  )
  select 'risk'::text, my.group_id, my.group_name, null::uuid, null::date, my.student_id, my.full_name,
         concat_ws('; ',
           case when l2.att = array['absent', 'absent'] then 'два пропуска подряд' end,
           case when array_length(m2.totals, 1) = 2 and m2.totals[1] <= m2.totals[2] - 30 then 'мок упал: ' || m2.totals[2] || ' → ' || m2.totals[1] end,
           case when my.target_score is null or my.sat_date is null then 'нет ' || concat_ws(' и ', case when my.target_score is null then 'цели' end, case when my.sat_date is null then 'даты SAT' end) end
         )::text
  from my
  left join last2 l2 on l2.student_id = my.student_id
  left join mocks2 m2 on m2.student_id = my.student_id
  where l2.att = array['absent', 'absent']
     or (array_length(m2.totals, 1) = 2 and m2.totals[1] <= m2.totals[2] - 30)
     or my.target_score is null or my.sat_date is null
  order by my.group_name, my.full_name;
end;
$$;

notify pgrst, 'reload schema';
