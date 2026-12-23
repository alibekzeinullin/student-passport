-- Откат migration-late-min.sql (введённые минуты опоздания удалятся)

drop function if exists public.lesson_roster(uuid);
create function public.lesson_roster(p_lesson uuid)
returns table (
  student_id uuid, full_name text, class_name text,
  attendance text, homework text, activity text, comment text, words smallint
)
language sql stable security definer set search_path = public
as $$
  select s.id, trim(s.last_name || ' ' || s.first_name), trim(coalesce(s.class_name, '') || ' ' || coalesce(s.school, '')),
         m.attendance, m.homework, m.activity, coalesce(m.comment, ''), m.words
  from public.lessons l
  join public.enrollments e on e.group_id = l.group_id
    and e.starts_on <= l.lesson_date and (e.ends_on is null or e.ends_on > l.lesson_date
      or (e.ends_on = l.lesson_date and e.end_reason is distinct from 'transfer'))
  join public.students s on s.id = e.student_id
  left join public.lesson_marks m on m.lesson_id = l.id and m.student_id = s.id
  where l.id = p_lesson
    and (public.is_head() or public.is_sat_staff() or public.is_admin())
  order by s.last_name, s.first_name;
$$;
revoke execute on function public.lesson_roster(uuid) from public, anon;
grant execute on function public.lesson_roster(uuid) to authenticated;
alter table public.lesson_marks drop column if exists late_min;

notify pgrst, 'reload schema';
