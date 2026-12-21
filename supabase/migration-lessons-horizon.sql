-- TODAY Scholars — занятия из расписания создаются на 180 дней вперёд (было 28), чтобы расписание было видно до конца курса.
-- Изменение слота по-прежнему пересоздаёт будущие неотмеченные занятия (триггер schedule_slots_reset_lessons).
-- Файл можно запускать повторно. Откат — rollback-lessons-horizon.sql.

create or replace function public.ensure_lessons(p_from date, p_to date)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_from date := greatest(p_from, public.local_today() - 120);
  v_to date := least(p_to, public.local_today() + 180);
  v_count integer;
begin
  if auth.uid() is null or v_from > v_to then
    return 0;
  end if;
  insert into public.lessons (group_id, slot_id, slot_date, lesson_date, starts_at, duration_min, title, kind)
  select s.group_id, s.id, d::date, d::date, s.starts_at, s.duration_min, s.title, s.kind
  from public.schedule_slots s
  join public.groups g on g.id = s.group_id and not g.archived
  left join public.streams st on st.id = g.stream_id
  cross join lateral generate_series(
    greatest(v_from, s.valid_from, coalesce(st.starts_on, v_from)),
    least(v_to, coalesce(s.valid_to, v_to), coalesce(st.ends_on, v_to)),
    interval '1 day'
  ) as d
  where extract(isodow from d) = s.weekday
  on conflict (slot_id, slot_date) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
