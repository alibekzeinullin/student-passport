-- TODAY Scholars — предпросмотр кабинета ученика для сотрудников («Посмотреть как ученик»)
-- Сайт присылает заголовок x-preview-student = id ученика. current_user_student_id() отдаёт этого ученика, только если:
--   1) запрос GET — PostgREST выполняет его в транзакции «только чтение», значит записать за ученика нельзя;
--   2) у вызывающего есть право смотреть ученика (can_preview_student): ментор, руководитель, старший учитель SAT,
--      учитель или куратор группы ученика. Сам ученик чужой кабинет так не увидит.
-- Иначе — как раньше: ученик из profiles. Файл можно запускать повторно. Откат — rollback-student-preview.sql.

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
revoke execute on function public.can_preview_student(uuid) from public, anon;
grant execute on function public.can_preview_student(uuid) to authenticated;

create or replace function public.current_user_student_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select x.sid::uuid
      from (select nullif(current_setting('request.headers', true), '')::json ->> 'x-preview-student' as sid) x
      where x.sid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and current_setting('request.method', true) = 'GET'
        and public.can_preview_student(x.sid::uuid)
    ),
    (select student_id from public.profiles where id = auth.uid())
  );
$$;

notify pgrst, 'reload schema';
