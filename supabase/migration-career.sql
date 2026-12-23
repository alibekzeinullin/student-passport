-- TODAY Scholars — профессия, Activities/Honors, Cambridge по попыткам, навыки с оценкой ментора
-- Файл можно запускать повторно.
--
-- 1) students.career — «Кем я хочу стать» (направления, история по четвертям, входные тесты).
--    Ученик меняет только направления и только как «ждёт подтверждения»; подтверждает ментор.
-- 2) Навыки: оценки ментора (mentor1/mentor2) ученик не меняет.
-- 3) portfolio_items: Activities/Honors (вид, классы, когда, уровень, «сильное/среднее»);
--    ученик может менять порядок (sort) даже у подтверждённых записей; «сильное/среднее» ставит ментор.
-- 4) Cambridge: имеющийся балл становится 1-й сдачей с месяцем прихода ученика.

alter table public.students add column if not exists career jsonb not null default '{}'::jsonb;

alter table public.portfolio_items add column if not exists kind text;
alter table public.portfolio_items add column if not exists grade_levels smallint[];
alter table public.portfolio_items add column if not exists timing text;
alter table public.portfolio_items add column if not exists recognition text;
alter table public.portfolio_items add column if not exists strength text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'portfolio_items_kind_check') then
    alter table public.portfolio_items add constraint portfolio_items_kind_check
      check (kind is null or kind in ('activity', 'honor'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'portfolio_items_timing_check') then
    alter table public.portfolio_items add constraint portfolio_items_timing_check
      check (timing is null or timing in ('school', 'break', 'all_year'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'portfolio_items_recognition_check') then
    alter table public.portfolio_items add constraint portfolio_items_recognition_check
      check (recognition is null or recognition in ('school', 'regional', 'national', 'international'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'portfolio_items_strength_check') then
    alter table public.portfolio_items add constraint portfolio_items_strength_check
      check (strength is null or strength in ('strong', 'medium'));
  end if;
end $$;

update public.portfolio_items
set kind = case when category = 'award' then 'honor' else 'activity' end
where kind is null;

-- Ученик: свои разделы карточки, направления «на подтверждение», навыки без оценок ментора
create or replace function public.enforce_student_update_rights()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Колонки, которые ученик может менять в своей карточке (с проверками ниже)
  v_allowed text[] := array[
    'academic_activities', 'projects', 'books', 'skills', 'sprint_tasks',
    'avatar_url', 'updated_at', 'career'
  ];
  v_old_sprints jsonb;
  v_new_sprints jsonb;
  v_old_appr jsonb;
  v_new_appr jsonb;
  v_bad int;
begin
  -- Админ — без ограничений.
  -- auth.uid() пустой — это SQL Editor / service role, тоже без ограничений.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if (to_jsonb(new) - v_allowed - 'vision_map') is distinct from (to_jsonb(old) - v_allowed - 'vision_map') then
    raise exception 'Недостаточно прав: это поле может менять только ментор'
      using errcode = '42501';
  end if;

  -- Vision Map: ученик меняет только свои цели года (Future Review)
  if (coalesce(new.vision_map, '{}'::jsonb) - 'futureAcademicGoals' - 'futureOtherGoals')
     is distinct from (coalesce(old.vision_map, '{}'::jsonb) - 'futureAcademicGoals' - 'futureOtherGoals') then
    raise exception 'В Vision Map ученик может менять только свои цели года'
      using errcode = '42501';
  end if;

  -- Спринты: ученик не может добавлять/удалять спринты и менять их название.
  select coalesce(jsonb_agg(jsonb_build_array(e->'id', e->'sprintLabel', e->'title') order by ord), '[]'::jsonb)
    into v_old_sprints
    from jsonb_array_elements(coalesce(old.sprint_tasks, '[]'::jsonb)) with ordinality as t(e, ord);

  select coalesce(jsonb_agg(jsonb_build_array(e->'id', e->'sprintLabel', e->'title') order by ord), '[]'::jsonb)
    into v_new_sprints
    from jsonb_array_elements(coalesce(new.sprint_tasks, '[]'::jsonb)) with ordinality as t(e, ord);

  if v_old_sprints is distinct from v_new_sprints then
    raise exception 'Недостаточно прав: список и названия спринтов меняет только ментор'
      using errcode = '42501';
  end if;

  -- Профессия: ученик меняет только направления; подтверждённые не трогает, новые — только «ждёт подтверждения»
  if new.career is distinct from old.career then
    if (coalesce(new.career, '{}'::jsonb) - 'directions') is distinct from (coalesce(old.career, '{}'::jsonb) - 'directions') then
      raise exception 'Входные тесты и историю выбора меняет ментор' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(e order by e->>'id'), '[]'::jsonb) into v_old_appr
      from jsonb_array_elements(case when jsonb_typeof(old.career->'directions') = 'array' then old.career->'directions' else '[]'::jsonb end) e
      where e->>'status' = 'approved';
    select coalesce(jsonb_agg(e order by e->>'id'), '[]'::jsonb) into v_new_appr
      from jsonb_array_elements(case when jsonb_typeof(new.career->'directions') = 'array' then new.career->'directions' else '[]'::jsonb end) e
      where e->>'status' = 'approved';
    if v_old_appr is distinct from v_new_appr then
      raise exception 'Подтверждённые направления меняет ментор' using errcode = '42501';
    end if;
  end if;

  -- Навыки: оценки ментора ученик не меняет и не ставит
  if new.skills is distinct from old.skills then
    select count(*) into v_bad
      from jsonb_array_elements(case when jsonb_typeof(new.skills) = 'array' then new.skills else '[]'::jsonb end) n
      left join lateral (
        select o from jsonb_array_elements(case when jsonb_typeof(old.skills) = 'array' then old.skills else '[]'::jsonb end) o
        where o->>'id' = n->>'id' limit 1
      ) prev on true
      where coalesce(n->'mentor1', 'null'::jsonb) is distinct from coalesce(prev.o->'mentor1', 'null'::jsonb)
         or coalesce(n->'mentor2', 'null'::jsonb) is distinct from coalesce(prev.o->'mentor2', 'null'::jsonb);
    if v_bad > 0 then
      raise exception 'Оценку навыка от ментора меняет только ментор' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- Портфолио: порядок ученик меняет сам; любая другая правка — снова на проверку; «сильное/среднее» — ментор
create or replace function public.portfolio_student_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - 'sort' - 'updated_at') = (to_jsonb(old) - 'sort' - 'updated_at') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'approved' then
    raise exception 'Подтверждённую запись меняет ментор' using errcode = '42501';
  end if;
  new.status := 'pending';
  if tg_op = 'UPDATE' then
    new.mentor_comment := old.mentor_comment;
    new.strength := old.strength;
  else
    new.mentor_comment := '';
    new.strength := null;
  end if;
  return new;
end;
$$;

-- Cambridge: имеющийся балл — 1-я сдача, датой — месяц прихода ученика (начало менторства или создание карточки)
update public.students s
set test_scores = coalesce(s.test_scores, '{}'::jsonb) || jsonb_build_object(
  'cambridgeAttempts',
  jsonb_build_array(jsonb_build_object(
    'id', 'cam-first',
    'date', to_char(
      coalesce(
        (select min(e.starts_on) from public.enrollments e where e.student_id = s.id and e.course_id = 'mentoring'),
        s.created_at::date
      ),
      'YYYY-MM-01'
    ),
    'score', (s.test_scores->>'cambridgeTest')::numeric
  ))
)
where s.test_scores->>'cambridgeTest' is not null
  and coalesce(jsonb_array_length(case when jsonb_typeof(s.test_scores->'cambridgeAttempts') = 'array' then s.test_scores->'cambridgeAttempts' end), 0) = 0;
notify pgrst, 'reload schema';
