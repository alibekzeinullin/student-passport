-- TODAY Scholars — отметки (посещение, ДЗ, активность, слова) можно ставить и исправлять в любой день после занятия,
-- любому, у кого есть право отмечать это занятие (can_mark_lesson). Раньше учителю — только 3 дня.
-- Будущее занятие по-прежнему не отмечается. Файл можно запускать повторно. Откат — rollback-no-mark-window.sql.

create or replace function public.enforce_mark_window()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_date date;
begin
  select lesson_date into v_date from public.lessons
  where id = coalesce(new.lesson_id, old.lesson_id);
  if v_date > public.local_today() then
    raise exception 'Занятие ещё не прошло — отметить можно в день занятия' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.marked_by := coalesce(auth.uid(), new.marked_by);
  return new;
end;
$$;
