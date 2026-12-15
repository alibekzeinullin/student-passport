-- Откат migration-student-preview.sql
create or replace function public.current_user_student_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select student_id from public.profiles where id = auth.uid();
$$;
drop function if exists public.can_preview_student(uuid);
notify pgrst, 'reload schema';
