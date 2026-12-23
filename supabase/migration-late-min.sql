-- TODAY Scholars — SAT: на сколько минут опоздал (lesson_marks.late_min), видно в журнале занятия и в «Attendance & HW».
-- Старые отметки не меняются (минуты у них пустые). Файл можно запускать повторно. Откат — rollback-late-min.sql.

alter table public.lesson_marks add column if not exists late_min smallint;
alter table public.lesson_marks drop constraint if exists lesson_marks_late_min_check;
alter table public.lesson_marks add constraint lesson_marks_late_min_check check (late_min between 1 and 300);

drop function if exists public.lesson_roster(uuid);
create function public.lesson_roster(p_lesson uuid)
returns table (
  student_id uuid, full_name text, class_name text,
  attendance text, homework text, activity text, comment text, words smallint, late_min smallint
)
language sql stable security definer set search_path = public
as $$
  select s.id, trim(s.last_name || ' ' || s.first_name), trim(coalesce(s.class_name, '') || ' ' || coalesce(s.school, '')),
         m.attendance, m.homework, m.activity, coalesce(m.comment, ''), m.words, m.late_min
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

notify pgrst, 'reload schema';
