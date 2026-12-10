-- TODAY Scholars — SAT: оценка «Слова» на занятиях Verbal (1/2/3 «жизни», 3 — выучил всё)
-- lesson_marks.words; в журнал занятия (lesson_roster), в статистику ученика (sat_student_info) и группы (sat_roster_stats)
-- добавляется среднее по словам. Файл можно запускать повторно. Откат — rollback-words.sql.

alter table public.lesson_marks add column if not exists words smallint check (words between 1 and 3);

drop function if exists public.lesson_roster(uuid);
create function public.lesson_roster(p_lesson uuid)
returns table (
  student_id uuid, full_name text, class_name text,
  attendance text, homework text, activity text, comment text, words smallint
)
language sql stable security definer set search_path = public
as $$
  select s.id, trim(s.last_name || ' ' || s.first_name), s.class_name,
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

drop function if exists public.sat_student_info(uuid);
create function public.sat_student_info(p_student uuid)
returns table (
  lessons_marked integer, attendance_pct integer, homework_pct integer,
  stream_starts_on date, weeks_total integer, words_avg numeric, words_marked integer
)
language sql stable security definer set search_path = public
as $$
  with marks as (
    select m.* from public.lesson_marks m
    join public.lessons l on l.id = m.lesson_id
    join public.groups g on g.id = l.group_id and g.course_id = 'sat'
    where m.student_id = p_student and l.status = 'planned' and l.kind = 'lesson'
  ),
  cur as (
    select st.starts_on, st.weeks_total
    from public.enrollments e
    join public.groups g on g.id = e.group_id
    left join public.streams st on st.id = g.stream_id
    where e.student_id = p_student and e.course_id = 'sat' and e.ends_on is null
    limit 1
  )
  select
    (select count(*) from marks where attendance is not null)::integer,
    (select round(100.0 * count(*) filter (where attendance in ('present', 'late'))
            / nullif(count(*) filter (where attendance is not null), 0))::integer from marks),
    (select round(100.0 * sum(case homework when 'done' then 1 when 'partial' then 0.5 else 0 end)
            / nullif(count(*) filter (where homework is not null), 0))::integer from marks),
    (select starts_on from cur),
    (select weeks_total from cur),
    (select round(avg(words), 1) from marks where words is not null),
    (select count(*) from marks where words is not null)::integer
  where public.can_view_student(p_student);
$$;
revoke execute on function public.sat_student_info(uuid) from public, anon;
grant execute on function public.sat_student_info(uuid) to authenticated;

drop function if exists public.sat_roster_stats();
create function public.sat_roster_stats()
returns table (student_id uuid, lessons_marked integer, attendance_pct integer, homework_pct integer, words_avg numeric)
language sql stable security definer set search_path = public
as $$
  select m.student_id,
    count(*) filter (where m.attendance is not null)::integer,
    round(100.0 * count(*) filter (where m.attendance in ('present', 'late'))
          / nullif(count(*) filter (where m.attendance is not null), 0))::integer,
    round(100.0 * sum(case m.homework when 'done' then 1 when 'partial' then 0.5 else 0 end)
          / nullif(count(*) filter (where m.homework is not null), 0))::integer,
    round(avg(m.words), 1)
  from public.lesson_marks m
  join public.lessons l on l.id = m.lesson_id and l.status = 'planned' and l.kind = 'lesson'
  join public.groups g on g.id = l.group_id and g.course_id = 'sat'
  where public.is_head() or public.is_sat_staff()
  group by m.student_id;
$$;
revoke execute on function public.sat_roster_stats() from public, anon;
grant execute on function public.sat_roster_stats() to authenticated;

notify pgrst, 'reload schema';
