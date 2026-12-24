-- Откат migration-review-auto.sql: разбор снова открывает только учитель

do $do$
begin
  execute replace(pg_get_functiondef('public.sat_attention()'::regprocedure), ' and not a.review_auto', '');
end $do$;

create or replace function public.attempt_result(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record; v_review boolean;
begin
  if not (public.own_attempt(p_attempt) or public.is_sat_team()) then raise exception 'Нет доступа'; end if;
  perform public.expire_attempt(p_attempt);
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is null then raise exception 'Тест ещё не завершён'; end if;
  select review_open into v_review from public.test_assignments where id = t.assignment_id;
  v_review := v_review or public.is_sat_team();
  return jsonb_build_object(
    'test_title', (select title from public.online_tests where id = t.test_id),
    'score', t.score, 'max_score', t.max_score, 'finished_at', t.finished_at, 'review_open', v_review,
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

drop function if exists public.attempt_review_at(uuid);
alter table public.test_assignments drop column if exists review_auto;

notify pgrst, 'reload schema';
