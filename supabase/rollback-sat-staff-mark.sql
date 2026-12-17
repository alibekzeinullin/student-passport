-- Откат migration-sat-staff-mark.sql: отмечать могут только учителя/кураторы своей группы, замена, старший учитель, руководитель.

create or replace function public.can_mark_lesson(p_lesson uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.lessons l
    join public.groups g on g.id = l.group_id
    where l.id = p_lesson
      and (
        public.is_head()
        or (g.course_id = 'sat' and public.has_staff_role('sat_senior_teacher'))
        or public.is_group_staff_on(l.group_id, l.lesson_date)
        or (l.teacher_id = auth.uid() and public.is_active_staff())
      )
  );
$$;
