-- TODAY Scholars — SAT: учителя и кураторы правят название, тему и дату практиса
-- practices.title_locked — правка вручную; синхронизация с тестом на сайте (sync_practice) её больше не перезаписывает.
-- practice_edit — правка (учитель/куратор своей группы, старший учитель, руководитель — can_edit_group);
-- practice_unlock — «вернуть как в тесте» (название и тема снова берутся из теста при следующей сдаче).
-- Файл можно запускать повторно. Откат — rollback-practice-edit.sql.

alter table public.practices add column if not exists title_locked boolean not null default false;

create or replace function public.sync_practice(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record; a record; s record;
  v_kind text; v_title text; v_mods integer; v_practice uuid; v_topic uuid; v_top integer; v_total integer; v_right integer; v_name text;
begin
  select * into t from public.test_attempts where id = p_attempt;
  if t is null or t.finished_at is null then return; end if;
  select kind, title into v_kind, v_title from public.online_tests where id = t.test_id;
  if v_kind <> 'practice' then return; end if;
  select * into a from public.test_assignments where id = t.assignment_id;
  select count(*) into v_mods from public.test_sections ts
  where ts.test_id = t.test_id and exists (select 1 from public.test_questions q where q.section_id = ts.id);
  if v_mods = 0 then return; end if;

  if v_mods = 1 then
    -- Одна секция — как раньше: один результат на весь практис
    select count(*) into v_total from public.test_questions q join public.test_sections ts on ts.id = q.section_id where ts.test_id = t.test_id;
    select q.topic_id into v_topic from public.test_questions q join public.test_sections ts on ts.id = q.section_id
    where ts.test_id = t.test_id and q.topic_id is not null group by q.topic_id order by count(*) desc limit 1;

    select id into v_practice from public.practices where assignment_id = a.id and test_section_id is null;
    if v_practice is null then
      insert into public.practices (group_id, practice_date, topic_id, title, max_score, created_by, assignment_id)
      values (a.group_id, (a.opens_at at time zone 'Asia/Almaty')::date, v_topic, v_title, least(v_total, 200), a.published_by, a.id)
      returning id into v_practice;
    else
      update public.practices set topic_id = case when title_locked then topic_id else v_topic end, title = case when title_locked then title else v_title end,
        max_score = least(v_total, 200) where id = v_practice;
    end if;

    select count(*) filter (where is_correct) into v_right from public.test_answers where attempt_id = p_attempt;
    insert into public.practice_results (practice_id, student_id, attempt, correct)
    values (v_practice, t.student_id, t.try_no, least(v_right, least(v_total, 200)))
    on conflict (practice_id, student_id, attempt) do update set correct = excluded.correct;
    return;
  end if;

  -- Несколько секций — отдельный результат у каждой
  for s in
    select ts.* from public.test_sections ts
    where ts.test_id = t.test_id and exists (select 1 from public.test_questions q where q.section_id = ts.id)
    order by ts.position
  loop
    select count(*) into v_total from public.test_questions q where q.section_id = s.id;
    -- Тема секции — только если ей посвящена хотя бы половина вопросов (накопительная секция остаётся без темы)
    select q.topic_id, count(*) into v_topic, v_top from public.test_questions q
    where q.section_id = s.id and q.topic_id is not null group by q.topic_id order by count(*) desc limit 1;
    if v_topic is not null and v_top * 2 < v_total then v_topic := null; end if;
    v_name := v_title || ' · ' || coalesce(nullif(trim(s.title), ''), 'Секция ' || s.position);

    select id into v_practice from public.practices where assignment_id = a.id and test_section_id = s.id;
    if v_practice is null then
      insert into public.practices (group_id, practice_date, topic_id, title, max_score, created_by, assignment_id, test_section_id, section)
      values (a.group_id, (a.opens_at at time zone 'Asia/Almaty')::date, v_topic, v_name, least(v_total, 200), a.published_by, a.id, s.id, s.section)
      returning id into v_practice;
    else
      update public.practices set topic_id = case when title_locked then topic_id else v_topic end, title = case when title_locked then title else v_name end,
        max_score = least(v_total, 200), section = s.section where id = v_practice;
    end if;

    select count(*) filter (where ans.is_correct) into v_right
    from public.test_answers ans join public.test_questions q on q.id = ans.question_id
    where ans.attempt_id = p_attempt and q.section_id = s.id;
    insert into public.practice_results (practice_id, student_id, attempt, correct)
    values (v_practice, t.student_id, t.try_no, least(v_right, least(v_total, 200)))
    on conflict (practice_id, student_id, attempt) do update set correct = excluded.correct;
  end loop;
end;
$$;
revoke execute on function public.sync_practice(uuid) from public, anon, authenticated;

create or replace function public.practice_edit(p_practice uuid, p_title text, p_topic uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select group_id into g from public.practices where id = p_practice;
  if g is null then raise exception 'Практис не найден'; end if;
  if not public.can_edit_group(g) then raise exception 'Нет доступа'; end if;
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'Название не может быть пустым'; end if;
  if p_topic is not null and not exists (select 1 from public.sat_topics where id = p_topic) then raise exception 'Тема не найдена'; end if;
  update public.practices
  set title = left(trim(p_title), 120), topic_id = p_topic, practice_date = coalesce(p_date, practice_date), title_locked = true
  where id = p_practice;
end;
$$;

create or replace function public.practice_unlock(p_practice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select group_id into g from public.practices where id = p_practice;
  if g is null then raise exception 'Практис не найден'; end if;
  if not public.can_edit_group(g) then raise exception 'Нет доступа'; end if;
  update public.practices set title_locked = false where id = p_practice;
end;
$$;

revoke execute on function public.practice_edit(uuid, text, uuid, date) from public, anon;
revoke execute on function public.practice_unlock(uuid) from public, anon;
grant execute on function public.practice_edit(uuid, text, uuid, date) to authenticated;
grant execute on function public.practice_unlock(uuid) to authenticated;

notify pgrst, 'reload schema';
