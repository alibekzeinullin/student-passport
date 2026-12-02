-- Digital Passport TODAY Scholars — SAT, этап 12: контакты учеников и родителей для команды SAT.
-- Учителя и кураторы SAT не читают таблицу students напрямую (там и закрытые поля), поэтому школа, телефоны
-- и родители отдаются функцией: любому сотруднику SAT — по ученикам SAT, директору/админу — по всем.
-- Файл можно запускать повторно. Откат — rollback-sat-12.sql.

create or replace function public.sat_students_basic(p_students uuid[])
returns table (
  id uuid, school text, class_name text, birth_date date, phone text, parent_name text, parent_phone text,
  email text, sat_note text, entrance_date date, entrance_verbal integer, entrance_math integer,
  entrance_note text, entrance_result text
)
language sql stable security definer set search_path = public
as $$
  select s.id, coalesce(s.school, ''), coalesce(s.class_name, ''), s.birth_date, coalesce(s.phone, ''),
    coalesce(s.parent_name, ''), coalesce(s.parent_phone, ''),
    case when s.email like '%@nologin.todayscholars.local' then '' else coalesce(s.email, '') end,
    coalesce(s.sat_note, ''), s.entrance_date, s.entrance_verbal, s.entrance_math,
    coalesce(s.entrance_note, ''), coalesce(s.entrance_result, '')
  from public.students s
  where s.id = any(p_students)
    and s.id <> coalesce(public.current_user_student_id(), '00000000-0000-0000-0000-000000000000'::uuid)
    and public.can_view_student(s.id);
$$;
revoke execute on function public.sat_students_basic(uuid[]) from public, anon;
grant execute on function public.sat_students_basic(uuid[]) to authenticated;

notify pgrst, 'reload schema';
