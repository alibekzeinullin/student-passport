-- Digital Passport TODAY Scholars — SAT, этап 9
-- 1) Тип теста (full mock / partial mock / practice) и заметка только для учителей
-- 2) Учитель Math и учитель Verbal в группе (group_staff.subject)
-- 3) Перенос в моки — после одобрения обоих учителей (test_approvals)
-- 4) Практис на сайте сам попадает в «Практисы»; одно перерешивание практиса
-- 5) Базовая информация об ученике (дата рождения, телефоны, важное)
-- 6) Инфосессии и моки в расписании (виды занятий)
-- 7) «Требует внимания»: пропуск занятия с темой
-- 8) Живое обновление (Supabase Realtime) для расписания, тестов и результатов
-- Файл можно запускать повторно. Откат — rollback-sat-9.sql.

-- 1) Тип теста и заметка учителя -------------------------------------------------------------
alter table public.online_tests add column if not exists kind text not null default 'full_mock';
alter table public.online_tests add column if not exists teacher_note text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'online_tests_kind_check') then
    alter table public.online_tests add constraint online_tests_kind_check check (kind in ('full_mock', 'partial_mock', 'practice'));
  end if;
end $$;
-- (online_tests ученикам не видны напрямую — заметка учителя до них не доходит; my_tests её не отдаёт)

-- 2) Предмет учителя в группе -------------------------------------------------------------------
alter table public.group_staff add column if not exists subject text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'group_staff_subject_check') then
    alter table public.group_staff add constraint group_staff_subject_check check (subject is null or (subject in ('math', 'verbal') and role = 'teacher'));
  end if;
end $$;

drop function if exists public.replace_group_staff(uuid, text, uuid, date);
create or replace function public.replace_group_staff(p_group uuid, p_role text, p_user uuid, p_date date, p_subject text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if not (public.is_head()
      or ((public.can_manage_sat() or public.can_edit_group(p_group))
          and exists (select 1 from public.groups where id = p_group and course_id = 'sat'))) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if p_role not in ('teacher', 'curator') then raise exception 'Неизвестная роль'; end if;
  if p_subject is not null and (p_role <> 'teacher' or p_subject not in ('math', 'verbal')) then raise exception 'Предмет — только у учителя: math или verbal'; end if;

  -- Учитель Math меняет только учителя Math; учитель без предмета (ведёт оба) — только такого же
  delete from public.group_staff
  where group_id = p_group and role = p_role and starts_on >= p_date
    and (p_role = 'curator' or subject is not distinct from p_subject);

  update public.group_staff
  set ends_on = p_date - 1
  where group_id = p_group and role = p_role
    and (p_role = 'curator' or subject is not distinct from p_subject)
    and (ends_on is null or ends_on >= p_date);

  if p_user is not null then
    insert into public.group_staff (group_id, user_id, role, starts_on, created_by, subject)
    values (p_group, p_user, p_role, p_date, auth.uid(), p_subject)
    returning id into v_id;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.replace_group_staff(uuid, text, uuid, date, text) from public, anon;
grant execute on function public.replace_group_staff(uuid, text, uuid, date, text) to authenticated;

-- 3) Одобрение раздела перед переносом в моки -------------------------------------------------------
alter table public.test_assignments add column if not exists mock_id uuid references public.mocks (id) on delete set null;

create table if not exists public.test_approvals (
  assignment_id uuid not null references public.test_assignments (id) on delete cascade,
  section text not null check (section in ('verbal', 'math')),
  approved_by uuid not null default auth.uid(),
  approved_at timestamptz not null default now(),
  primary key (assignment_id, section)
);
alter table public.test_approvals enable row level security;
drop policy if exists "test_approvals_select" on public.test_approvals;
create policy "test_approvals_select" on public.test_approvals for select to authenticated using (public.is_sat_team());

-- Кто одобряет раздел: учитель группы с этим предметом (или учитель без предмета), руководитель, старший учитель
create or replace function public.can_approve_section(p_assignment uuid, p_section text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_head() or public.can_manage_sat() or exists (
    select 1 from public.test_assignments a
    join public.group_staff gs on gs.group_id = a.group_id
    where a.id = p_assignment and gs.user_id = auth.uid() and gs.role = 'teacher'
      and (gs.subject is null or gs.subject = p_section)
      and gs.starts_on <= (now() at time zone 'Asia/Almaty')::date
      and (gs.ends_on is null or gs.ends_on >= (now() at time zone 'Asia/Almaty')::date)
  );
$$;

create or replace function public.approve_test_section(p_assignment uuid, p_section text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_section not in ('verbal', 'math') then raise exception 'Раздел: verbal или math'; end if;
  if not public.can_approve_section(p_assignment, p_section) then
    raise exception 'Одобрить раздел может учитель этого предмета в группе' using errcode = '42501';
  end if;
  if exists (select 1 from public.test_assignments where id = p_assignment and mock_id is not null) then
    raise exception 'Баллы уже перенесены в моки';
  end if;
  if p_on then
    insert into public.test_approvals (assignment_id, section) values (p_assignment, p_section)
    on conflict (assignment_id, section) do update set approved_by = auth.uid(), approved_at = now();
  else
    delete from public.test_approvals where assignment_id = p_assignment and section = p_section;
  end if;
end;
$$;
revoke execute on function public.can_approve_section(uuid, text) from public, anon;
revoke execute on function public.approve_test_section(uuid, text, boolean) from public, anon;
grant execute on function public.can_approve_section(uuid, text) to authenticated;
grant execute on function public.approve_test_section(uuid, text, boolean) to authenticated;

-- Перенос в моки (на сервере): только после одобрения всех разделов теста; один раз на группу.
-- Балл раздела 200–800 — по доле набранных баллов в модулях раздела (как раньше считал сайт).
drop function if exists public.mark_assignment_transferred(uuid, uuid);
create or replace function public.transfer_test_to_mock(p_assignment uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare a record; v_title text; v_kind text; v_stream uuid; v_mock uuid; n integer;
begin
  select * into a from public.test_assignments where id = p_assignment;
  if a is null then raise exception 'Публикация не найдена'; end if;
  if not (public.is_head() or public.can_manage_sat() or public.can_edit_group(a.group_id)) then
    raise exception 'Нет прав на эту группу' using errcode = '42501';
  end if;
  select title, kind into v_title, v_kind from public.online_tests where id = a.test_id;
  if v_kind <> 'full_mock' then raise exception 'В моки переносится только Full mock'; end if;
  if a.mock_id is not null then raise exception 'Баллы этой группы уже перенесены'; end if;
  if exists (
    select distinct s.section from public.test_sections s where s.test_id = a.test_id
    except select section from public.test_approvals where assignment_id = p_assignment
  ) then
    raise exception 'Сначала оба учителя (Verbal и Math) одобряют результаты';
  end if;
  select stream_id into v_stream from public.groups where id = a.group_id;
  insert into public.mocks (stream_id, title, mock_date, created_by)
  values (v_stream, v_title || ' (онлайн)', (now() at time zone 'Asia/Almaty')::date, auth.uid())
  returning id into v_mock;

  insert into public.mock_results (mock_id, student_id, verbal, math, entered_by)
  select v_mock, t.student_id,
    (round((200 + 600 * least(1, greatest(0, x.v_got / nullif(x.v_max, 0)))) / 10) * 10)::integer,
    (round((200 + 600 * least(1, greatest(0, x.m_got / nullif(x.m_max, 0)))) / 10) * 10)::integer,
    auth.uid()
  from public.test_attempts t
  cross join lateral (
    select
      sum(case when s.section = 'verbal' then coalesce(an.points_awarded, 0) else 0 end) as v_got,
      sum(case when s.section = 'verbal' then q.points else 0 end) as v_max,
      sum(case when s.section = 'math' then coalesce(an.points_awarded, 0) else 0 end) as m_got,
      sum(case when s.section = 'math' then q.points else 0 end) as m_max
    from public.test_questions q
    join public.test_sections s on s.id = q.section_id and s.test_id = t.test_id
    left join public.test_answers an on an.attempt_id = t.id and an.question_id = q.id
  ) x
  where t.assignment_id = p_assignment and t.try_no = 1 and t.finished_at is not null
    and x.v_max > 0 and x.m_max > 0;
  get diagnostics n = row_count;

  update public.test_assignments set mock_id = v_mock where id = p_assignment;
  return n;
end;
$$;
revoke execute on function public.transfer_test_to_mock(uuid) from public, anon;
grant execute on function public.transfer_test_to_mock(uuid) to authenticated;

-- 4) Перерешивание и авто-практисы ----------------------------------------------------------------------
alter table public.test_attempts add column if not exists try_no smallint not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'test_attempts_try_no_check') then
    alter table public.test_attempts add constraint test_attempts_try_no_check check (try_no between 1 and 2);
  end if;
  if exists (select 1 from pg_constraint where conname = 'test_attempts_test_id_student_id_key') then
    alter table public.test_attempts drop constraint test_attempts_test_id_student_id_key;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'test_attempts_test_student_try_key') then
    alter table public.test_attempts add constraint test_attempts_test_student_try_key unique (test_id, student_id, try_no);
  end if;
end $$;

alter table public.practices add column if not exists assignment_id uuid references public.test_assignments (id) on delete cascade;
create unique index if not exists practices_assignment_idx on public.practices (assignment_id) where assignment_id is not null;

-- Практис с сайта → строка в «Практисах» группы: тема — самая частая тема вопросов, задач — число вопросов
create or replace function public.sync_practice(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; a record; v_kind text; v_title text; v_practice uuid; v_topic uuid; v_total integer; v_right integer;
begin
  select * into t from public.test_attempts where id = p_attempt;
  if t is null or t.finished_at is null then return; end if;
  select kind, title into v_kind, v_title from public.online_tests where id = t.test_id;
  if v_kind <> 'practice' then return; end if;
  select * into a from public.test_assignments where id = t.assignment_id;
  select count(*) into v_total from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.test_id;
  if v_total = 0 then return; end if;
  select q.topic_id into v_topic from public.test_questions q join public.test_sections s on s.id = q.section_id
  where s.test_id = t.test_id and q.topic_id is not null group by q.topic_id order by count(*) desc limit 1;

  select id into v_practice from public.practices where assignment_id = a.id;
  if v_practice is null then
    insert into public.practices (group_id, practice_date, topic_id, title, max_score, created_by, assignment_id)
    values (a.group_id, (a.opens_at at time zone 'Asia/Almaty')::date, v_topic, v_title, least(v_total, 200), a.published_by, a.id)
    returning id into v_practice;
  else
    update public.practices set topic_id = v_topic, title = v_title, max_score = least(v_total, 200) where id = v_practice;
  end if;

  select count(*) filter (where is_correct) into v_right from public.test_answers where attempt_id = p_attempt;
  insert into public.practice_results (practice_id, student_id, attempt, correct)
  values (v_practice, t.student_id, t.try_no, least(v_right, least(v_total, 200)))
  on conflict (practice_id, student_id, attempt) do update set correct = excluded.correct;
end;
$$;
revoke execute on function public.sync_practice(uuid) from public, anon, authenticated;

create or replace function public.score_attempt(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_test uuid;
begin
  select test_id into v_test from public.test_attempts where id = p_attempt;
  insert into public.test_answers (attempt_id, question_id, answer)
  select p_attempt, q.id, '' from public.test_questions q
  join public.test_sections s on s.id = q.section_id
  where s.test_id = v_test
  on conflict do nothing;

  update public.test_answers a
  set is_correct = public.test_is_correct(q.kind, q.answer, a.answer),
      points_awarded = case when public.test_is_correct(q.kind, q.answer, a.answer) then q.points else 0 end
  from public.test_questions q
  where a.attempt_id = p_attempt and q.id = a.question_id;

  update public.test_attempts t set
    score = (select coalesce(sum(points_awarded), 0) from public.test_answers where attempt_id = p_attempt),
    max_score = (select coalesce(sum(q.points), 0) from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = v_test)
  where t.id = p_attempt;

  perform public.sync_practice(p_attempt);
end;
$$;
revoke execute on function public.score_attempt(uuid) from public, anon, authenticated;

-- Список тестов ученика: тип, первая попытка и перерешивание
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

-- Старт; p_retake — перерешать практис (один раз, после первой попытки, из дома тоже можно)
drop function if exists public.start_test(uuid, text);
create or replace function public.start_test(p_assignment uuid, p_code text default null, p_retake boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := public.current_user_student_id();
  a record;
  v_id uuid;
  v_kind text;
begin
  select * into a from public.test_assignments where id = p_assignment;
  if a is null or v_student is null then raise exception 'Тест не найден'; end if;
  if not exists (select 1 from public.enrollments e where e.group_id = a.group_id and e.student_id = v_student and e.ends_on is null) then
    raise exception 'Этот тест не для вашей группы';
  end if;
  select kind into v_kind from public.online_tests where id = a.test_id;

  if coalesce(p_retake, false) then
    if v_kind <> 'practice' then raise exception 'Перерешать можно только практис'; end if;
    select id into v_id from public.test_attempts where test_id = a.test_id and student_id = v_student and try_no = 2;
    if v_id is not null then return v_id; end if;
    if not exists (select 1 from public.test_attempts where test_id = a.test_id and student_id = v_student and try_no = 1 and finished_at is not null) then
      raise exception 'Сначала решите практис в первый раз';
    end if;
    insert into public.test_attempts (assignment_id, test_id, student_id, current_position, section_started_at, try_no)
    values (a.id, a.test_id, v_student, (select min(position) from public.test_sections where test_id = a.test_id), now(), 2)
    returning id into v_id;
    return v_id;
  end if;

  select id into v_id from public.test_attempts where test_id = a.test_id and student_id = v_student and try_no = 1;
  if v_id is not null then return v_id; end if;
  if now() < a.opens_at then raise exception 'Тест ещё не открыт'; end if;
  if a.closes_at is not null and now() > a.closes_at then raise exception 'Тест уже закрыт'; end if;
  if a.gated then
    if not exists (select 1 from public.test_allowed x where x.assignment_id = a.id and x.student_id = v_student) then
      raise exception 'Учитель ещё не открыл вам этот тест — он запускается на занятии';
    end if;
    if a.access_code is null or a.code_until is null or a.code_until < now() then
      raise exception 'Код не действует — попросите учителя открыть тест заново';
    end if;
    if coalesce(trim(p_code), '') <> a.access_code then raise exception 'Неверный код'; end if;
  end if;
  if not exists (select 1 from public.test_sections where test_id = a.test_id) then raise exception 'В тесте нет модулей'; end if;
  insert into public.test_attempts (assignment_id, test_id, student_id, current_position, section_started_at)
  values (a.id, a.test_id, v_student, (select min(position) from public.test_sections where test_id = a.test_id), now())
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.start_test(uuid, text, boolean) from public, anon;
grant execute on function public.start_test(uuid, text, boolean) to authenticated;

-- 5) Базовая информация об ученике ---------------------------------------------------------------------
alter table public.students add column if not exists birth_date date;
alter table public.students add column if not exists phone text not null default '';
alter table public.students add column if not exists parent_name text not null default '';
alter table public.students add column if not exists parent_phone text not null default '';
alter table public.students add column if not exists sat_note text not null default '';

create or replace function public.set_student_basic(
  p_student uuid, p_school text, p_class text, p_birth date, p_phone text, p_parent_name text, p_parent_phone text, p_note text
)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_head() or public.can_edit_sat_student(p_student)) then
    raise exception 'Нет прав' using errcode = '42501';
  end if;
  update public.students set
    school = left(coalesce(trim(p_school), ''), 200),
    class_name = left(coalesce(trim(p_class), ''), 40),
    birth_date = p_birth,
    phone = left(coalesce(trim(p_phone), ''), 40),
    parent_name = left(coalesce(trim(p_parent_name), ''), 120),
    parent_phone = left(coalesce(trim(p_parent_phone), ''), 40),
    sat_note = left(coalesce(p_note, ''), 2000)
  where id = p_student;
end;
$$;
revoke execute on function public.set_student_basic(uuid, text, text, date, text, text, text, text) from public, anon;
grant execute on function public.set_student_basic(uuid, text, text, date, text, text, text, text) to authenticated;

-- Вступительный экзамен (старые результаты вносит учитель; для новеньких — онлайн-тест или вручную)
alter table public.students add column if not exists entrance_date date;
alter table public.students add column if not exists entrance_verbal integer check (entrance_verbal is null or entrance_verbal between 200 and 800);
alter table public.students add column if not exists entrance_math integer check (entrance_math is null or entrance_math between 200 and 800);
alter table public.students add column if not exists entrance_note text not null default '';

create or replace function public.set_student_entrance(p_student uuid, p_date date, p_verbal integer, p_math integer, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_head() or public.can_edit_sat_student(p_student)) then
    raise exception 'Нет прав' using errcode = '42501';
  end if;
  update public.students set entrance_date = p_date, entrance_verbal = p_verbal, entrance_math = p_math,
    entrance_note = left(coalesce(p_note, ''), 1000)
  where id = p_student;
end;
$$;
revoke execute on function public.set_student_entrance(uuid, date, integer, integer, text) from public, anon;
grant execute on function public.set_student_entrance(uuid, date, integer, integer, text) to authenticated;

-- Место в группе по каждому моку (история) — ученику про себя, команде — про любого своего ученика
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
    select m.id, m.title, m.mock_date, r.total from public.mocks m
    join public.mock_results r on r.mock_id = m.id and r.student_id = p_student and r.total is not null
  )
  select mine.id, mine.title, mine.mock_date,
    (select count(*) + 1 from public.mock_results r where r.mock_id = mine.id and r.total > mine.total and r.student_id in (select student_id from mates))::integer,
    (select count(*) from public.mock_results r where r.mock_id = mine.id and r.total is not null and r.student_id in (select student_id from mates))::integer,
    mine.total
  from mine
  where p_student = public.current_user_student_id() or public.can_view_student(p_student)
  order by mine.mock_date;
$$;
revoke execute on function public.mock_rank_history(uuid) from public, anon;
grant execute on function public.mock_rank_history(uuid) to authenticated;

-- 6) Виды занятий: инфосессия и мок в расписании ---------------------------------------------------------
alter table public.schedule_slots drop constraint if exists schedule_slots_kind_check;
alter table public.schedule_slots add constraint schedule_slots_kind_check check (kind in ('lesson', 'office_hours', 'info_session', 'mock'));
alter table public.lessons drop constraint if exists lessons_kind_check;
alter table public.lessons add constraint lessons_kind_check check (kind in ('lesson', 'office_hours', 'info_session', 'mock'));

-- 7) «Требует внимания»: пропуски занятий с темой (за 14 дней) ------------------------------------------------
create or replace function public.sat_missed_topics()
returns table (group_id uuid, group_name text, lesson_id uuid, lesson_date date, student_id uuid, student_name text, topic text)
language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Almaty')::date;
begin
  if not (public.is_admin() or public.is_head() or public.is_sat_staff()) then return; end if;
  return query
  select l.group_id, g.name, l.id, l.lesson_date, s.id, trim(s.last_name || ' ' || s.first_name),
         coalesce(nullif(trim(l.topic), ''), l.title)
  from public.lesson_marks m
  join public.lessons l on l.id = m.lesson_id
  join public.groups g on g.id = l.group_id
  join public.students s on s.id = m.student_id
  where m.attendance = 'absent' and l.kind = 'lesson' and l.status = 'planned'
    and nullif(trim(l.topic), '') is not null
    and l.lesson_date between v_today - 14 and v_today
    and l.group_id in (select public.my_sat_groups())
  order by l.lesson_date desc, s.last_name;
end;
$$;
revoke execute on function public.sat_missed_topics() from public, anon;
grant execute on function public.sat_missed_topics() to authenticated;

-- 8) Живое обновление ------------------------------------------------------------------------------------------
do $$
declare tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['lessons', 'lesson_marks', 'test_assignments', 'test_attempts', 'practices', 'practice_results', 'mocks', 'mock_results', 'sat_comments', 'group_staff', 'enrollments', 'test_approvals'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
