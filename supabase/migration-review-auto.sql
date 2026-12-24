-- TODAY Scholars — SAT: разбор теста открывается ученику сам, через 10 минут после того, как закончилось его время.
-- Время ученика = начало + минуты всех модулей (если сдал позже из-за перерывов — от сдачи). Сдал раньше — ждёт конца своего
-- времени, чтобы не подсказать тем, кто ещё пишет. Учитель может открыть раньше (review_open) или выключить (review_auto).
-- Домашки — по-своему, не затронуты. Файл можно запускать повторно. Откат — rollback-review-auto.sql.

alter table public.test_assignments add column if not exists review_auto boolean not null default true;

create or replace function public.attempt_review_at(p_attempt uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select greatest(at.finished_at, at.started_at + make_interval(mins => (select coalesce(sum(s.minutes), 0)::integer from public.test_sections s where s.test_id = at.test_id)))
         + interval '10 minutes'
  from public.test_attempts at
  join public.test_assignments a on a.id = at.assignment_id
  join public.online_tests t on t.id = at.test_id
  where at.id = p_attempt and at.finished_at is not null and a.review_auto and t.kind <> 'homework';
$$;
revoke execute on function public.attempt_review_at(uuid) from public, anon, authenticated;

create or replace function public.attempt_result(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record; v_review boolean; v_at timestamptz;
begin
  if not (public.own_attempt(p_attempt) or public.is_sat_team()) then raise exception 'Нет доступа'; end if;
  perform public.expire_attempt(p_attempt);
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is null then raise exception 'Тест ещё не завершён'; end if;
  select review_open into v_review from public.test_assignments where id = t.assignment_id;
  v_at := public.attempt_review_at(p_attempt);
  v_review := v_review or public.is_sat_team() or coalesce(v_at <= now(), false);
  return jsonb_build_object(
    'test_title', (select title from public.online_tests where id = t.test_id),
    'score', t.score, 'max_score', t.max_score, 'finished_at', t.finished_at, 'review_open', v_review, 'review_at', v_at,
    'sections', (select jsonb_agg(jsonb_build_object('title', s.title, 'section', s.section,
        'score', (select coalesce(sum(a.points_awarded), 0) from public.test_answers a join public.test_questions q on q.id = a.question_id where a.attempt_id = p_attempt and q.section_id = s.id),
        'max', (select coalesce(sum(q.points), 0) from public.test_questions q where q.section_id = s.id)) order by s.position)
      from public.test_sections s where s.test_id = t.test_id),
    'topics', (select coalesce(jsonb_agg(x order by x->>'pct'), '[]'::jsonb) from (
        select jsonb_build_object('topic', coalesce(tp.name, nullif(q.topic_label, ''), 'Без темы'), 'section', s.section,
          'correct', count(*) filter (where a.is_correct), 'total', count(*),
          'pct', lpad(round(100.0 * count(*) filter (where a.is_correct) / count(*))::text, 3, '0')) as x
        from public.test_answers a
        join public.test_questions q on q.id = a.question_id
        join public.test_sections s on s.id = q.section_id
        left join public.sat_topics tp on tp.id = q.topic_id
        where a.attempt_id = p_attempt
        group by coalesce(tp.name, nullif(q.topic_label, ''), 'Без темы'), s.section) y),
    'questions', (select jsonb_agg(jsonb_build_object('position', q.position, 'section_title', s.title, 'is_correct', a.is_correct,
          'answer', a.answer, 'topic', coalesce(tp.name, nullif(q.topic_label, ''), ''),
          'stem', case when v_review then q.stem else null end,
          'passage', case when v_review then q.passage else null end,
          'options', case when v_review then q.options else null end,
          'image', case when v_review then q.image else null end,
          'kind', q.kind,
          'correct_answer', case when v_review then q.answer else null end) order by s.position, q.position)
      from public.test_answers a
      join public.test_questions q on q.id = a.question_id
      join public.test_sections s on s.id = q.section_id
      left join public.sat_topics tp on tp.id = q.topic_id
      where a.attempt_id = p_attempt)
  );
end;
$$;

-- «Тесты без разбора» — только там, где автоматический разбор выключен (меняем одно условие, остальное как есть)
do $do$
declare v text := pg_get_functiondef('public.sat_attention()'::regprocedure);
begin
  if v not like '%a.review_auto%' then
    execute replace(v, 'and not a.review_open', 'and not a.review_open and not a.review_auto');
  end if;
end $do$;

notify pgrst, 'reload schema';
