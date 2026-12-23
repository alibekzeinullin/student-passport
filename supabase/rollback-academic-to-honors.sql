-- Откат migration-academic-to-honors.sql: убрать перенесённые записи (название совпадает со старым),
-- снять пометку. Переименованные после переноса останутся — удалить вручную.
delete from public.portfolio_items p
using public.students s, jsonb_array_elements(s.academic_activities) a
where p.student_id = s.id and a ? 'movedAt'
  and jsonb_typeof(s.academic_activities) = 'array'
  and p.title like left(regexp_replace(trim(a->>'name'), '\s+', ' ', 'g'), 100) || '%';

update public.students s
set academic_activities = (select jsonb_agg(a - 'movedAt' order by ord) from jsonb_array_elements(s.academic_activities) with ordinality as t(a, ord))
where jsonb_typeof(s.academic_activities) = 'array' and jsonb_array_length(s.academic_activities) > 0;
