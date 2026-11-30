-- Digital Passport TODAY Scholars — SAT, этап 8: обязательный перерыв 10 минут между Verbal и Math (как на SAT)
-- После последнего модуля Verbal таймер первого модуля Math стартует через 10 минут. Во время перерыва
-- вопросы не выдаются и ответы не принимаются. Файл можно запускать повторно. Откат — rollback-sat-8.sql.

create or replace function public.advance_attempt(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; v_next integer; v_from text; v_to text;
begin
  select * into t from public.test_attempts where id = p_attempt for update;
  if t.finished_at is not null then return; end if;
  select min(position) into v_next from public.test_sections where test_id = t.test_id and position > t.current_position;
  if v_next is null then
    update public.test_attempts set finished_at = now() where id = p_attempt;
    perform public.score_attempt(p_attempt);
  else
    select section into v_from from public.test_sections where test_id = t.test_id and position = t.current_position;
    select section into v_to from public.test_sections where test_id = t.test_id and position = v_next;
    update public.test_attempts
    set current_position = v_next,
        section_started_at = now() + case when v_from = 'verbal' and v_to = 'math' then interval '10 minutes' else interval '0' end
    where id = p_attempt;
  end if;
end;
$$;

create or replace function public.attempt_state(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record; s record; v_left integer; v_break integer;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  perform public.expire_attempt(p_attempt);
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is not null then
    return jsonb_build_object('finished', true, 'test_title', (select title from public.online_tests where id = t.test_id));
  end if;
  select * into s from public.test_sections where test_id = t.test_id and position = t.current_position;
  v_break := greatest(0, ceil(extract(epoch from (t.section_started_at - now())))::integer);
  if now() < t.section_started_at then
    v_left := s.minutes * 60;
  else
    v_left := greatest(0, extract(epoch from (t.section_started_at + make_interval(mins => s.minutes) - now()))::integer);
  end if;
  return jsonb_build_object(
    'finished', false,
    'test_title', (select title from public.online_tests where id = t.test_id),
    'break_seconds_left', v_break,
    'sections', (select jsonb_agg(jsonb_build_object('position', x.position, 'title', x.title, 'section', x.section, 'minutes', x.minutes,
                   'count', (select count(*) from public.test_questions q where q.section_id = x.id)) order by x.position)
                 from public.test_sections x where x.test_id = t.test_id),
    'current', jsonb_build_object('position', s.position, 'title', s.title, 'section', s.section, 'minutes', s.minutes, 'calculator', s.calculator, 'seconds_left', v_left),
    -- во время перерыва вопросы следующего модуля не показываем
    'questions', case when v_break > 0 then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position, 'kind', q.kind, 'passage', q.passage, 'stem', q.stem,
                   'image', q.image, 'options', q.options, 'points', q.points) order by q.position)
                 from public.test_questions q where q.section_id = s.id), '[]'::jsonb) end,
    'answers', coalesce((select jsonb_object_agg(a.question_id, jsonb_build_object('answer', a.answer, 'flagged', a.flagged))
                 from public.test_answers a join public.test_questions q on q.id = a.question_id
                 where a.attempt_id = p_attempt and q.section_id = s.id), '{}'::jsonb)
  );
end;
$$;

create or replace function public.save_test_answer(p_attempt uuid, p_question uuid, p_answer text, p_flagged boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare t record; v_minutes integer;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is not null then return false; end if;
  if now() < t.section_started_at then raise exception 'Сейчас перерыв'; end if;
  select minutes into v_minutes from public.test_sections where test_id = t.test_id and position = t.current_position;
  if now() > t.section_started_at + make_interval(mins => v_minutes) + interval '20 seconds' then
    perform public.expire_attempt(p_attempt);
    return false;
  end if;
  if not exists (
    select 1 from public.test_questions q join public.test_sections s on s.id = q.section_id
    where q.id = p_question and s.test_id = t.test_id and s.position = t.current_position
  ) then
    raise exception 'Вопрос не из текущего модуля';
  end if;
  insert into public.test_answers (attempt_id, question_id, answer, flagged, updated_at)
  values (p_attempt, p_question, left(coalesce(p_answer, ''), 50), coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id) do update set answer = excluded.answer, flagged = excluded.flagged, updated_at = now();
  return true;
end;
$$;

-- Во время перерыва модуль Math нельзя «пропустить» кнопкой
create or replace function public.next_test_section(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is null and now() < t.section_started_at then raise exception 'Сейчас перерыв'; end if;
  perform public.advance_attempt(p_attempt);
end;
$$;

notify pgrst, 'reload schema';
