-- TODAY Scholars — «Результаты» по вкладкам: Mock Tests / Practice Tests / Partial Mock Tests.
-- 1) mocks.kind: 'full' — полный мок, 'partial' — частичный (Partial mock). Частичные не идут в «лучший балл»,
--    место в группе и «мок упал» в «Требует внимания».
-- 2) sat_comments.section: 'general' — обычный комментарий, 'office_hours' — заметка office hours
--    (показывается в блоке Office hours карточки ученика).
-- Файл можно запускать повторно. Откат — rollback-results-tabs.sql.

alter table public.mocks add column if not exists kind text not null default 'full';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mocks_kind_check') then
    alter table public.mocks add constraint mocks_kind_check check (kind in ('full', 'partial'));
  end if;
end $$;

alter table public.sat_comments add column if not exists section text not null default 'general';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sat_comments_section_check') then
    alter table public.sat_comments add constraint sat_comments_section_check check (section in ('general', 'office_hours'));
  end if;
end $$;

create or replace function public.my_mock_rank(p_student uuid)
returns table (mock_title text, mock_date date, place integer, total_students integer, score integer)
language sql stable security definer set search_path = public
as $$
  with me as (
    select e.group_id from public.enrollments e
    where e.student_id = p_student and e.course_id = 'sat' and e.ends_on is null
    limit 1
  ),
  mates as (
    select e.student_id from public.enrollments e, me
    where e.group_id = me.group_id and e.course_id = 'sat' and e.ends_on is null
  ),
  last_mock as (
    select m.id, m.title, m.mock_date from public.mocks m
    join public.mock_results r on r.mock_id = m.id and r.student_id = p_student and r.total is not null
    where m.kind = 'full'
    order by coalesce(m.mock_date::timestamptz, m.created_at) desc, m.created_at desc
    limit 1
  ),
  scores as (
    select r.student_id, r.total from public.mock_results r, last_mock lm
    where r.mock_id = lm.id and r.total is not null and r.student_id in (select student_id from mates)
  )
  select lm.title, lm.mock_date,
    (select count(*) + 1 from scores s where s.total > (select total from scores where student_id = p_student))::integer,
    (select count(*) from scores)::integer,
    (select total from scores where student_id = p_student)
  from last_mock lm
  where p_student = public.current_user_student_id() or public.can_view_student(p_student);
$$;

create or replace function public.mock_rank_history(p_student uuid)
returns table (mock_id uuid, mock_title text, mock_date date, place integer, total_students integer, score integer)
language sql stable security definer set search_path = public
as $$
  with me as (
    select e.group_id from public.enrollments e
    where e.student_id = p_student and e.course_id = 'sat' and e.ends_on is null
    limit 1
  ),
  mates as (
    select e.student_id from public.enrollments e, me
    where e.group_id = me.group_id and e.course_id = 'sat' and e.ends_on is null
  ),
  mine as (
    select m.id, m.title, m.mock_date, m.created_at, r.total from public.mocks m
    join public.mock_results r on r.mock_id = m.id and r.student_id = p_student and r.total is not null
    where m.kind = 'full'
  )
  select mine.id, mine.title, mine.mock_date,
    (select count(*) + 1 from public.mock_results r where r.mock_id = mine.id and r.total > mine.total and r.student_id in (select student_id from mates))::integer,
    (select count(*) from public.mock_results r where r.mock_id = mine.id and r.total is not null and r.student_id in (select student_id from mates))::integer,
    mine.total
  from mine
  where p_student = public.current_user_student_id() or public.can_view_student(p_student)
  order by coalesce(mine.mock_date::timestamptz, mine.created_at), mine.created_at;
$$;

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
    and t.kind <> 'homework'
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
      where r.student_id = my.student_id and r.total is not null and m.kind = 'full'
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
