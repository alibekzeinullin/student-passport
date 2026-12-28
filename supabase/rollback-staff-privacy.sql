-- Откат migration-staff-privacy.sql. ВНИМАНИЕ: отчёты об office hours удаляются вместе с таблицей.


drop policy if exists staff_tasks_select on public.staff_tasks;
create policy staff_tasks_select on public.staff_tasks for select to authenticated using (public.can_see_task_board(board_id));

drop policy if exists staff_tasks_update on public.staff_tasks;
create policy staff_tasks_update on public.staff_tasks for update to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or assignee = auth.uid() or public.is_head()))
  with check (public.can_see_task_board(board_id));

drop policy if exists staff_tasks_delete on public.staff_tasks;
create policy staff_tasks_delete on public.staff_tasks for delete to authenticated
  using (public.can_see_task_board(board_id) and (created_by = auth.uid() or public.is_head()));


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
revoke all on function public.sat_roster_stats() from public, anon;
grant execute on function public.sat_roster_stats() to authenticated;

drop table if exists public.sat_session_reports;
drop function if exists public.sat_session_reports_touch();
drop function if exists public.sat_session_reports_done();

notify pgrst, 'reload schema';
