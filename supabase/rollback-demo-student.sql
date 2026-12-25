-- Откат migration-demo-student.sql. Пробный ученик и все его данные удаляются.
delete from public.homework_assignments a
  where exists (select 1 from public.homework_items i join public.students s on s.id = i.student_id where i.assignment_id = a.id and s.is_demo)
    and not exists (select 1 from public.homework_items i join public.students s on s.id = i.student_id where i.assignment_id = a.id and not s.is_demo);
delete from public.students where is_demo;

drop function if exists public.reset_demo_student();
drop trigger if exists activity_log_skip_demo on public.activity_log;
drop function if exists public.activity_log_skip_demo();
drop function if exists public.is_demo_student(uuid);

create or replace function public.my_book_rank()
returns table (accepted integer, place integer, total_students integer)
language sql stable security definer set search_path = public as $$
  with counts as (
    select s.id as student_id, count(b.id) filter (where b.status = 'accepted') as accepted
    from public.students s
    left join public.book_reports b on b.student_id = s.id
    where coalesce(s.status, 'active') = 'active' or s.id = public.current_user_student_id()
    group by s.id
  ),
  ranked as (select student_id, accepted, rank() over (order by accepted desc) as place from counts)
  select r.accepted::int, r.place::int, (select count(*) from counts)::int
  from ranked r where r.student_id = public.current_user_student_id();
$$;
create or replace function public.my_essay_rank()
returns table (accepted integer, place integer, total_students integer)
language sql stable security definer set search_path = public as $$
  with counts as (
    select s.id as student_id, count(distinct e.topic_id) filter (where e.status = 'accepted') as accepted
    from public.students s
    left join public.essay_submissions e on e.student_id = s.id
    where coalesce(s.status, 'active') = 'active' or s.id = public.current_user_student_id()
    group by s.id
  ),
  ranked as (select student_id, accepted, rank() over (order by accepted desc) as place from counts)
  select r.accepted::int, r.place::int, (select count(*) from counts)::int
  from ranked r where r.student_id = public.current_user_student_id();
$$;
create or replace function public.search_students_for_enrollment(p_query text)
returns table (id uuid, full_name text, class_name text, school text)
language sql stable security definer set search_path = public as $$
  select s.id, trim(s.last_name || ' ' || s.first_name), s.class_name, s.school
  from public.students s
  where (public.can_manage_sat() or public.is_head() or exists (
          select 1 from public.group_staff gs
          where gs.user_id = auth.uid() and (gs.ends_on is null or gs.ends_on >= current_date)
        ))
    and public.is_active_staff()
    and length(trim(coalesce(p_query, ''))) >= 2
    and (s.first_name || ' ' || s.last_name || ' ' || s.last_name || ' ' || s.first_name || ' ' || s.email)
        ilike '%' || trim(p_query) || '%'
  order by s.last_name, s.first_name
  limit 20;
$$;

alter table public.students drop column if exists is_demo;
notify pgrst, 'reload schema';
