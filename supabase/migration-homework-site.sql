-- TODAY Scholars — SAT: домашки на сайте
-- Домашка = онлайн-тест вида 'homework' (без модулей для учителя, без таймера и перерыва, решается дома).
-- Назначается группам со сроком (closes_at) и порогом «сдал» (pass_pct, ставит учитель).
-- Перерешивать можно до срока; в зачёт — лучшая попытка; правильные ответы — после срока.
-- Файл можно запускать повторно. Откат — rollback-homework-site.sql.

-- 1) Вид теста, попытки, порог -------------------------------------------------------------------
alter table public.online_tests drop constraint if exists online_tests_kind_check;
alter table public.online_tests add constraint online_tests_kind_check check (kind in ('full_mock', 'partial_mock', 'practice', 'homework'));
alter table public.test_attempts drop constraint if exists test_attempts_try_no_check;
alter table public.test_attempts add constraint test_attempts_try_no_check check (try_no between 1 and 99);
alter table public.test_assignments add column if not exists pass_pct smallint check (pass_pct between 0 and 100);

-- 2) Ученик ------------------------------------------------------------------------------------------
create or replace function public.hw_assignment_ok(p_assignment uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.test_assignments a
    join public.online_tests t on t.id = a.test_id and t.kind = 'homework'
    join public.enrollments e on e.group_id = a.group_id and e.ends_on is null and e.student_id = public.current_user_student_id()
    where a.id = p_assignment
  );
$$;

-- Начать или продолжить: незавершённая попытка; если все сданы и срок не прошёл — новая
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

-- Всё для страницы домашки: задания (ответы — только после срока), мои ответы, лучшая попытка
create or replace function public.hw_view(p_assignment uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.current_user_student_id(); a record; t record; v_open record; v_best record; v_after boolean; v_tries integer;
begin
  if not public.hw_assignment_ok(p_assignment) then raise exception 'Домашка не найдена'; end if;
  select * into a from public.test_assignments where id = p_assignment;
  select * into t from public.online_tests where id = a.test_id;
  v_after := a.closes_at is not null and now() > a.closes_at;
  select * into v_open from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is null order by try_no desc limit 1;
  select * into v_best from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is not null
    order by score desc nulls last, finished_at desc limit 1;
  select count(*) into v_tries from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is not null;
  return jsonb_build_object(
    'title', t.title, 'description', t.description, 'opens_at', a.opens_at, 'closes_at', a.closes_at, 'pass_pct', a.pass_pct,
    'after_deadline', v_after, 'tries', v_tries,
    'attempt_id', v_open.id,
    'best', case when v_best.id is null then null else jsonb_build_object('score', v_best.score, 'max', v_best.max_score, 'finished_at', v_best.finished_at) end,
    'questions', (select coalesce(jsonb_agg(x.j order by x.n), '[]'::jsonb) from (
      select row_number() over (order by s.position, q.position) as n, jsonb_build_object(
        'id', q.id, 'n', row_number() over (order by s.position, q.position), 'kind', q.kind, 'passage', q.passage, 'stem', q.stem,
        'image', q.image, 'options', q.options, 'section', s.section,
        'my', (select ans.answer from public.test_answers ans where ans.attempt_id = coalesce(v_open.id, v_best.id) and ans.question_id = q.id),
        'correct', case when v_after then (select ans.is_correct from public.test_answers ans where ans.attempt_id = v_best.id and ans.question_id = q.id) end,
        'key', case when v_after then q.answer end
      ) as j
      from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.id) x)
  );
end;
$$;

create or replace function public.hw_save(p_attempt uuid, p_question uuid, p_answer text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t record; v_close timestamptz;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is not null then return false; end if;
  if not exists (select 1 from public.online_tests o where o.id = t.test_id and o.kind = 'homework') then raise exception 'Это не домашка'; end if;
  select closes_at into v_close from public.test_assignments where id = t.assignment_id;
  if v_close is not null and now() > v_close + interval '2 minutes' then raise exception 'Срок сдачи прошёл'; end if;
  if not exists (select 1 from public.test_questions q join public.test_sections s on s.id = q.section_id where q.id = p_question and s.test_id = t.test_id) then
    raise exception 'Вопрос не из этой домашки';
  end if;
  insert into public.test_answers (attempt_id, question_id, answer, updated_at)
  values (p_attempt, p_question, left(coalesce(p_answer, ''), 50), now())
  on conflict (attempt_id, question_id) do update set answer = excluded.answer, updated_at = now();
  return true;
end;
$$;

create or replace function public.hw_submit(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record; v_close timestamptz;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  select * into t from public.test_attempts where id = p_attempt;
  if not exists (select 1 from public.online_tests o where o.id = t.test_id and o.kind = 'homework') then raise exception 'Это не домашка'; end if;
  if t.finished_at is null then
    select closes_at into v_close from public.test_assignments where id = t.assignment_id;
    if v_close is not null and now() > v_close + interval '2 minutes' then raise exception 'Срок сдачи прошёл'; end if;
    perform public.score_attempt(p_attempt);
    update public.test_attempts set finished_at = now() where id = p_attempt;
  end if;
  select * into t from public.test_attempts where id = p_attempt;
  return jsonb_build_object('score', t.score, 'max', t.max_score);
end;
$$;

-- Домашки ученика (для кабинета)
drop function if exists public.my_homework();
create or replace function public.my_homework()
returns table (
  assignment_id uuid, title text, opens_at timestamptz, closes_at timestamptz, pass_pct smallint, questions integer, section text,
  tries integer, best_score numeric, max_score numeric, in_progress boolean
)
language sql stable security definer set search_path = public as $$
  select a.id, t.title, a.opens_at, a.closes_at, a.pass_pct,
    (select count(*) from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.id)::integer,
    (select s.section from public.test_sections s where s.test_id = t.id order by s.position limit 1),
    (select count(*) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null)::integer,
    (select max(x.score) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null),
    (select max(x.max_score) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null),
    exists (select 1 from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is null)
  from public.test_assignments a
  join public.online_tests t on t.id = a.test_id and t.kind = 'homework'
  join public.enrollments e on e.group_id = a.group_id and e.ends_on is null and e.student_id = public.current_user_student_id()
  where a.opens_at <= now() and (a.closes_at is null or a.closes_at > now() - interval '30 days')
  order by a.closes_at desc nulls last;
$$;

-- 3) Учитель -------------------------------------------------------------------------------------------
-- Итог по ученику: лучшая попытка и статус по порогу
drop function if exists public.hw_results(uuid);
create or replace function public.hw_results(p_test uuid)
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

-- Где ошибаются: доля верных по лучшим попыткам
create or replace function public.hw_question_stats(p_test uuid)
returns table (question_id uuid, n integer, stem text, topic text, correct integer, answered integer)
language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (x.student_id) x.id
    from public.test_attempts x
    where x.test_id = p_test and x.finished_at is not null
    order by x.student_id, x.score desc nulls last, x.finished_at desc
  )
  select q.id, (row_number() over (order by s.position, q.position))::integer, left(q.stem, 140),
    coalesce(tp.name, nullif(q.topic_label, ''), ''),
    (select count(*) from public.test_answers ans where ans.question_id = q.id and ans.attempt_id in (select id from best) and ans.is_correct)::integer,
    (select count(*) from public.test_answers ans where ans.question_id = q.id and ans.attempt_id in (select id from best))::integer
  from public.test_questions q
  join public.test_sections s on s.id = q.section_id
  left join public.sat_topics tp on tp.id = q.topic_id
  where s.test_id = p_test and public.is_sat_team()
  order by s.position, q.position;
$$;

-- Подсказка для отметок занятия: статус по домашкам на сайте со сроком между прошлым и этим занятием
create or replace function public.hw_marks_for_lesson(p_lesson uuid)
returns table (student_id uuid, status text, titles text)
language sql stable security definer set search_path = public as $$
  with l as (
    select id, group_id, (lesson_date + starts_at) at time zone 'Asia/Almaty' as at_ts from public.lessons where id = p_lesson
  ),
  prev as (
    select coalesce(max((p.lesson_date + p.starts_at) at time zone 'Asia/Almaty'), (select at_ts from l) - interval '14 days') as at_ts
    from public.lessons p, l
    where p.group_id = l.group_id and p.kind = 'lesson' and p.status = 'planned' and p.id <> l.id
      and (p.lesson_date + p.starts_at) at time zone 'Asia/Almaty' < l.at_ts
  ),
  hw as (
    select a.id, a.pass_pct, t.title from public.test_assignments a
    join public.online_tests t on t.id = a.test_id and t.kind = 'homework', l, prev
    where a.group_id = l.group_id and a.closes_at is not null and a.closes_at > prev.at_ts and a.closes_at <= l.at_ts + interval '3 hours'
  ),
  per as (
    select e.student_id, hw.id, hw.title,
      case
        when b.best is not null and b.mx > 0 and 100.0 * b.best / b.mx >= coalesce(hw.pass_pct, 0) then 2
        when b.best is not null then 1 else 0
      end as st
    from hw
    join l on true
    join public.enrollments e on e.group_id = l.group_id and e.ends_on is null
    left join lateral (
      select max(x.score) as best, max(x.max_score) as mx from public.test_attempts x
      where x.assignment_id = hw.id and x.student_id = e.student_id and x.finished_at is not null
    ) b on true
  )
  select student_id,
    case when min(st) = 2 then 'done' when max(st) = 0 then 'none' else 'partial' end,
    string_agg(title, ', ' order by title)
  from per
  where public.is_sat_team()
  group by student_id;
$$;

revoke execute on function public.hw_assignment_ok(uuid) from public, anon;
revoke execute on function public.hw_start(uuid) from public, anon;
revoke execute on function public.hw_view(uuid) from public, anon;
revoke execute on function public.hw_save(uuid, uuid, text) from public, anon;
revoke execute on function public.hw_submit(uuid) from public, anon;
revoke execute on function public.my_homework() from public, anon;
revoke execute on function public.hw_results(uuid) from public, anon;
revoke execute on function public.hw_question_stats(uuid) from public, anon;
revoke execute on function public.hw_marks_for_lesson(uuid) from public, anon;
grant execute on function public.hw_assignment_ok(uuid) to authenticated;
grant execute on function public.hw_start(uuid) to authenticated;
grant execute on function public.hw_view(uuid) to authenticated;
grant execute on function public.hw_save(uuid, uuid, text) to authenticated;
grant execute on function public.hw_submit(uuid) to authenticated;
grant execute on function public.my_homework() to authenticated;
grant execute on function public.hw_results(uuid) to authenticated;
grant execute on function public.hw_question_stats(uuid) to authenticated;
grant execute on function public.hw_marks_for_lesson(uuid) to authenticated;

-- 4) Домашки не показываются среди тестов ученика и в «Тесты без разбора» ------------------------------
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
  where a.opens_at <= now() + interval '14 days' and t.kind <> 'homework'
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
