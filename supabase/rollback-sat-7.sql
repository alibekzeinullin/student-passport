-- Откат migration-sat-7.sql: создавать и править группы снова могут только руководитель и старший учитель.
drop trigger if exists groups_assign_creator on public.groups;
drop function if exists public.groups_assign_creator();
drop policy if exists "groups_insert" on public.groups;
drop policy if exists "groups_update" on public.groups;
drop policy if exists "groups_delete" on public.groups;
drop policy if exists "groups_write" on public.groups;
create policy "groups_write" on public.groups for all to authenticated
using (public.is_head() or (course_id = 'sat' and public.can_manage_sat()))
with check (public.is_head() or (course_id = 'sat' and public.can_manage_sat()));
drop policy if exists "group_staff_write" on public.group_staff;
create policy "group_staff_write" on public.group_staff for all to authenticated
using (public.is_head() or (public.can_manage_sat() and exists (select 1 from public.groups g where g.id = group_staff.group_id and g.course_id = 'sat')))
with check (public.is_head() or (public.can_manage_sat() and exists (select 1 from public.groups g where g.id = group_staff.group_id and g.course_id = 'sat')));
-- replace_group_staff: заново выполните его определение из migration-sat-1.sql
notify pgrst, 'reload schema';
