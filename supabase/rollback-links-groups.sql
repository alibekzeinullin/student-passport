-- Откат: ссылки снова видны всем ученикам курса
drop policy if exists "useful_links_select" on public.useful_links;
create policy "useful_links_select" on public.useful_links for select to authenticated
using (public.is_admin() or public.is_head() or public.is_sat_staff() or public.student_has_course(course_id));
alter table public.useful_links drop column if exists group_ids;
drop function if exists public.student_in_any_group(uuid[]);
notify pgrst, 'reload schema';
