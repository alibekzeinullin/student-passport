-- Откат migration-career.sql: прежние проверки прав ученика; Cambridge-сдачи и новые поля портфолио удаляются,
-- колонка students.career удаляется (данные «Кем я хочу стать» и входных тестов пропадут).

create or replace function public.enforce_student_update_rights()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed text[] := array[
    'academic_activities', 'projects', 'books', 'skills', 'sprint_tasks',
    'avatar_url', 'updated_at'
  ];
  v_old_sprints jsonb;
  v_new_sprints jsonb;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if (to_jsonb(new) - v_allowed - 'vision_map') is distinct from (to_jsonb(old) - v_allowed - 'vision_map') then
    raise exception 'Недостаточно прав: это поле может менять только ментор'
      using errcode = '42501';
  end if;

  if (coalesce(new.vision_map, '{}'::jsonb) - 'futureAcademicGoals' - 'futureOtherGoals')
     is distinct from (coalesce(old.vision_map, '{}'::jsonb) - 'futureAcademicGoals' - 'futureOtherGoals') then
    raise exception 'В Vision Map ученик может менять только свои цели года'
      using errcode = '42501';
  end if;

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

  return new;
end;
$$;

create or replace function public.portfolio_student_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'approved' then
    raise exception 'Подтверждённую запись меняет ментор' using errcode = '42501';
  end if;
  new.status := 'pending';
  if tg_op = 'UPDATE' then new.mentor_comment := old.mentor_comment; else new.mentor_comment := ''; end if;
  return new;
end;
$$;

update public.students set test_scores = test_scores - 'cambridgeAttempts' where test_scores ? 'cambridgeAttempts';

alter table public.portfolio_items drop constraint if exists portfolio_items_kind_check;
alter table public.portfolio_items drop constraint if exists portfolio_items_timing_check;
alter table public.portfolio_items drop constraint if exists portfolio_items_recognition_check;
alter table public.portfolio_items drop constraint if exists portfolio_items_strength_check;
alter table public.portfolio_items drop column if exists kind;
alter table public.portfolio_items drop column if exists grade_levels;
alter table public.portfolio_items drop column if exists timing;
alter table public.portfolio_items drop column if exists recognition;
alter table public.portfolio_items drop column if exists strength;

alter table public.students drop column if exists career;

notify pgrst, 'reload schema';
