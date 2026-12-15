-- Откат migration-staff-preview.sql
alter role authenticator reset pgrst.db_pre_request;
notify pgrst, 'reload config';
drop function if exists public.preview_pre_request();
create or replace function public.can_preview_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'student') <> 'student'
    and (
      public.is_admin() or public.is_head() or public.can_manage_sat()
      or exists (
        select 1 from public.enrollments e
        where e.student_id = p_student and e.ends_on is null and e.group_id in (select public.my_sat_groups())
      )
    );
$$;
notify pgrst, 'reload schema';
