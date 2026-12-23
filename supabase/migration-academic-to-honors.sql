-- TODAY Scholars — «Академическая активность» → Activities и Honors
-- Файл можно запускать повторно: перенесённая запись помечается movedAt и второй раз не переносится.
--
-- Завершённые олимпиады, конкурсы, хакатоны → Honors (к названию добавляется результат).
-- Текущие кружки и проекты, завершённое «Другое» → Activities.
-- Планы («В планах», «Подана») и записи без названия не переносятся: это ещё не награды.
-- Сами старые записи остаются в students.academic_activities. Родители их уже видели, поэтому статус — «подтверждено».

with src as (
  select s.id as student_id, t.ord, a,
         regexp_replace(trim(a->>'name'), '\s+', ' ', 'g') as name,
         trim(coalesce(a->>'result', '')) as result,
         a->>'type' as type,
         case when a->>'status' = 'Завершено' and coalesce(a->>'type', '') <> 'Другое' then 'honor' else 'activity' end as kind
  from public.students s,
       jsonb_array_elements(case when jsonb_typeof(s.academic_activities) = 'array' then s.academic_activities else '[]'::jsonb end) with ordinality as t(a, ord)
  where trim(coalesce(a->>'name', '')) <> ''
    and a->>'status' in ('Завершено', 'В процессе')
    and not (a ? 'movedAt')
)
insert into public.portfolio_items (student_id, category, kind, title, role, description, status, sort)
select student_id,
       case when kind = 'honor' then 'award' else 'other' end,
       kind,
       left(case when kind = 'honor' and result <> '' then name || ' — ' || result else name end, 100),
       '',
       case when kind = 'activity' then left(result, 150) else '' end,
       'approved',
       (select count(*) from public.portfolio_items p where p.student_id = src.student_id and coalesce(p.kind, 'activity') = src.kind)
         + row_number() over (partition by student_id, kind order by ord) - 1
from src;

update public.students s
set academic_activities = (
  select jsonb_agg(
    case
      when trim(coalesce(a->>'name', '')) <> '' and a->>'status' in ('Завершено', 'В процессе') and not (a ? 'movedAt')
        then a || jsonb_build_object('movedAt', to_char(now(), 'YYYY-MM-DD'))
      else a
    end order by ord)
  from jsonb_array_elements(s.academic_activities) with ordinality as t(a, ord)
)
where jsonb_typeof(s.academic_activities) = 'array' and jsonb_array_length(s.academic_activities) > 0;
