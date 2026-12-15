-- TODAY Scholars — SAT: назначенное доп. занятие видно ученику в расписании
-- my_extra_lessons() — доп. занятия текущего ученика, у которых куратор поставил время (sat_extra_requests.scheduled_at).
-- Комментарий учителя (проблемная тема) ученику не отдаём — он для команды.
-- Файл можно запускать повторно. Откат — rollback-extra-student.sql.

create or replace function public.my_extra_lessons()
returns table (id uuid, scheduled_at timestamptz, status text, curator_name text)
language sql stable security definer set search_path = public as $$
  select r.id, r.scheduled_at, r.status,
    coalesce(
      (select sm.full_name from public.staff_members sm where sm.user_id = r.done_by),
      (select sm.full_name from public.group_staff gs join public.staff_members sm on sm.user_id = gs.user_id
        where gs.group_id = r.group_id and gs.role = 'curator' and (gs.ends_on is null or gs.ends_on >= current_date) limit 1),
      ''
    )
  from public.sat_extra_requests r
  where public.current_user_student_id() = any (r.student_ids)
    and r.scheduled_at is not null
    and r.scheduled_at > now() - interval '60 days'
  order by r.scheduled_at;
$$;
revoke execute on function public.my_extra_lessons() from public, anon;
grant execute on function public.my_extra_lessons() to authenticated;

notify pgrst, 'reload schema';
