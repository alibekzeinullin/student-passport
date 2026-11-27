-- Digital Passport TODAY Scholars — SAT, этап 7
-- Учителя, кураторы и старшие учителя SAT могут создавать группы и править свои группы
-- (название, город, поток, архив, состав учителей и кураторов). Создатель группы сразу становится в ней
-- учителем (или куратором, если он куратор). Удалять группы по-прежнему могут только руководитель и старший учитель.
-- Файл можно запускать повторно. Откат — rollback-sat-7.sql.

drop policy if exists "groups_write" on public.groups;
drop policy if exists "groups_insert" on public.groups;
create policy "groups_insert" on public.groups for insert to authenticated
with check (public.is_head() or (course_id = 'sat' and (public.can_manage_sat() or public.is_sat_staff())));

drop policy if exists "groups_update" on public.groups;
create policy "groups_update" on public.groups for update to authenticated
using (public.is_head() or (course_id = 'sat' and (public.can_manage_sat() or public.can_edit_group(id))))
with check (public.is_head() or (course_id = 'sat' and (public.can_manage_sat() or public.can_edit_group(id))));

drop policy if exists "groups_delete" on public.groups;
create policy "groups_delete" on public.groups for delete to authenticated
using (public.is_head() or (course_id = 'sat' and public.can_manage_sat()));

-- Кто создал группу (и не руководитель / не старший учитель) — сразу её учитель или куратор
create or replace function public.groups_assign_creator()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or new.course_id <> 'sat' or public.is_head() or public.can_manage_sat() then return new; end if;
  if not public.is_sat_staff() then return new; end if;
  insert into public.group_staff (group_id, user_id, role, starts_on, created_by)
  values (
    new.id, auth.uid(),
    case when public.has_staff_role('sat_curator') and not public.has_staff_role('sat_teacher') then 'curator' else 'teacher' end,
    (now() at time zone 'Asia/Almaty')::date, auth.uid()
  );
  return new;
end;
$$;
drop trigger if exists groups_assign_creator on public.groups;
create trigger groups_assign_creator after insert on public.groups
for each row execute function public.groups_assign_creator();

-- Учителя и кураторы своей группы тоже назначают коллег
drop policy if exists "group_staff_write" on public.group_staff;
create policy "group_staff_write" on public.group_staff for all to authenticated
using (
  public.is_head()
  or (public.can_manage_sat() and exists (select 1 from public.groups g where g.id = group_staff.group_id and g.course_id = 'sat'))
  or public.can_edit_group(group_staff.group_id)
)
with check (
  public.is_head()
  or (public.can_manage_sat() and exists (select 1 from public.groups g where g.id = group_staff.group_id and g.course_id = 'sat'))
  or public.can_edit_group(group_staff.group_id)
);

create or replace function public.replace_group_staff(p_group uuid, p_role text, p_user uuid, p_date date)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if not (public.is_head()
      or ((public.can_manage_sat() or public.can_edit_group(p_group))
          and exists (select 1 from public.groups where id = p_group and course_id = 'sat'))) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if p_role not in ('teacher', 'curator') then raise exception 'Неизвестная роль'; end if;

  delete from public.group_staff
  where group_id = p_group and role = p_role and starts_on >= p_date;

  update public.group_staff
  set ends_on = p_date - 1
  where group_id = p_group and role = p_role
    and (ends_on is null or ends_on >= p_date);

  if p_user is not null then
    insert into public.group_staff (group_id, user_id, role, starts_on, created_by)
    values (p_group, p_user, p_role, p_date, auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

notify pgrst, 'reload schema';
