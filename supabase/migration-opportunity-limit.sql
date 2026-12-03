-- TODAY Scholars — лимит возможностей: ученик сам держит в работе не больше N возможностей из ленты (по умолчанию 5).
-- «В работе» = выбрана учеником из ленты и ещё не завершена (статус «planned»). Что добавил ментор — не считается.
-- Ментор меняет лимит в карточке ученика. Файл можно запускать повторно. Откат — rollback-opportunity-limit.sql.

alter table public.students add column if not exists opportunity_limit integer not null default 5;
alter table public.students drop constraint if exists students_opportunity_limit_check;
alter table public.students add constraint students_opportunity_limit_check check (opportunity_limit between 1 and 50);
-- Ученик не может поднять себе лимит: колонки нет в списке разрешённых ученику (enforce_student_update_rights).

create or replace function public.enforce_opportunity_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_limit integer;
  v_active integer;
begin
  if auth.uid() is null or public.is_admin() or public.is_head() then
    return new;
  end if;
  if new.opportunity_id is null or new.created_by_admin or new.status <> 'planned' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'planned' and old.opportunity_id is not null and not old.created_by_admin then
    return new; -- уже была в работе — правка даты/заметки
  end if;
  select coalesce(opportunity_limit, 5) into v_limit from public.students where id = new.student_id;
  select count(*) into v_active from public.student_deadlines d
    where d.student_id = new.student_id and d.opportunity_id is not null and not d.created_by_admin
      and d.status = 'planned' and d.id <> new.id;
  if v_active >= v_limit then
    raise exception 'OPPORTUNITY_LIMIT:% В работе уже % из % возможностей', v_limit, v_active, v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists student_deadlines_opportunity_limit on public.student_deadlines;
create trigger student_deadlines_opportunity_limit before insert or update on public.student_deadlines
for each row execute function public.enforce_opportunity_limit();

notify pgrst, 'reload schema';
