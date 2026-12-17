-- Откат migration-no-mark-window.sql: снова 3 дня для учителя (старший учитель и руководитель — без ограничения).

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
  if auth.uid() is not null
     and not (public.is_head() or public.has_staff_role('sat_senior_teacher'))
     and v_date < public.local_today() - 3 then
    raise exception 'Прошло больше 3 дней — исправить отметки может старший учитель или руководитель'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.marked_by := coalesce(auth.uid(), new.marked_by);
  return new;
end;
$$;
