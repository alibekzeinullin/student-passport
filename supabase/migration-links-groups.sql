-- TODAY Scholars — полезные ссылки для выбранных групп
-- useful_links.group_ids: пусто — ссылку видят все ученики курса; иначе — только ученики этих групп.
-- Файл можно запускать повторно. Откат — rollback-links-groups.sql.

alter table public.useful_links add column if not exists group_ids uuid[] not null default '{}';

-- Ученик сейчас в одной из групп
create or replace function public.student_in_any_group(p_groups uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_user_student_id() is not null and exists (
    select 1 from public.enrollments e
    where e.student_id = public.current_user_student_id() and e.ends_on is null and e.group_id = any(p_groups)
  );
$$;
revoke execute on function public.student_in_any_group(uuid[]) from public, anon;
grant execute on function public.student_in_any_group(uuid[]) to authenticated;

drop policy if exists "useful_links_select" on public.useful_links;
create policy "useful_links_select" on public.useful_links for select to authenticated
using (
  public.is_admin() or public.is_head() or public.is_sat_staff()
  or (public.student_has_course(course_id) and (cardinality(group_ids) = 0 or public.student_in_any_group(group_ids)))
);

notify pgrst, 'reload schema';
