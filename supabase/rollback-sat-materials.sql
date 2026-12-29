-- Откат migration-sat-materials.sql: раздел «Материалы». Файлы в хранилище (bucket materials) удалите в Supabase → Storage.
drop trigger if exists lessons_materials_ins on public.lessons;
drop trigger if exists lessons_materials_upd on public.lessons;
drop trigger if exists lessons_materials_del on public.lessons;
drop policy if exists "materials_read" on storage.objects;
drop policy if exists "materials_insert" on storage.objects;
drop policy if exists "materials_delete" on storage.objects;
drop function if exists public.can_read_material(text);
drop function if exists public.save_group_plan(uuid, text, uuid, uuid, date, text);
drop function if exists public.set_lesson_material(uuid, text, uuid);
drop function if exists public.open_lesson_material(uuid, boolean);
drop function if exists public.group_materials(uuid, date, date);
drop function if exists public.my_materials();
drop table if exists public.lesson_materials, public.group_material_plans, public.material_files, public.material_lessons, public.material_bases cascade;
drop function if exists public.materials_after_lessons();
drop function if exists public.materials_after_base();
drop function if exists public.sync_group_materials(uuid, text, boolean);
drop function if exists public.sync_group_material_homework(uuid, text);
drop function if exists public.material_opens_at(timestamptz, integer, timestamptz, text);
drop function if exists public.lesson_start_at(date, time);
drop function if exists public.lesson_subject(text);
alter table public.test_assignments drop column if exists auto_subject, drop column if exists lesson_id, drop column if exists deadline_manual;

-- Домашки: как было — после срока не сдать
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
revoke execute on function public.my_homework() from public, anon;
grant execute on function public.my_homework() to authenticated;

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
