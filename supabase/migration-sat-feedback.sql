-- TODAY Scholars — SAT: «Мои сильные стороны / Мои точки роста» у ученика
-- До 3 пунктов в каждом списке, отдельно от учителя Verbal и учителя Math. Пишут учителя группы ученика
-- (учитель с предметом — только свой предмет; старший учитель, куратор, руководитель — оба). Ученик видит своё.
-- Файл можно запускать повторно. Откат — rollback-sat-feedback.sql.

create table if not exists public.sat_feedback (
  student_id uuid not null references public.students (id) on delete cascade,
  subject text not null check (subject in ('verbal', 'math')),
  strengths text[] not null default '{}' check (cardinality(strengths) <= 3),
  growth text[] not null default '{}' check (cardinality(growth) <= 3),
  updated_by uuid,
  author_name text not null default '',
  updated_at timestamptz not null default now(),
  primary key (student_id, subject)
);

alter table public.sat_feedback enable row level security;
drop policy if exists "sat_feedback_select" on public.sat_feedback;
create policy "sat_feedback_select" on public.sat_feedback for select to authenticated
using (student_id = public.current_user_student_id() or public.is_sat_team());
grant select on public.sat_feedback to authenticated;

-- Может ли текущий сотрудник писать «сильные стороны / точки роста» этому ученику по предмету
create or replace function public.can_write_sat_feedback(p_student uuid, p_subject text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.enrollments e
    where e.student_id = p_student and e.course_id = 'sat' and e.ends_on is null and e.group_id is not null
      and public.can_edit_group(e.group_id)
      and (
        public.is_head() or public.has_staff_role('sat_senior_teacher') or public.has_staff_role('sat_curator')
        or exists (
          select 1 from public.group_staff gs
          where gs.group_id = e.group_id and gs.user_id = auth.uid()
            and gs.starts_on <= current_date and (gs.ends_on is null or gs.ends_on >= current_date)
            and (gs.subject is null or gs.subject = p_subject)
        )
      )
  );
$$;

create or replace function public.sat_feedback_save(p_student uuid, p_subject text, p_strengths text[], p_growth text[])
returns void language plpgsql security definer set search_path = public as $$
declare s text[]; g text[];
begin
  if p_subject not in ('verbal', 'math') then raise exception 'Предмет: verbal или math'; end if;
  if not public.can_write_sat_feedback(p_student, p_subject) then raise exception 'Нет доступа'; end if;
  select coalesce(array_agg(left(trim(x), 200) order by n), '{}') into s
    from unnest(coalesce(p_strengths, '{}')) with ordinality as u(x, n) where trim(x) <> '';
  select coalesce(array_agg(left(trim(x), 200) order by n), '{}') into g
    from unnest(coalesce(p_growth, '{}')) with ordinality as u(x, n) where trim(x) <> '';
  if cardinality(s) > 3 or cardinality(g) > 3 then raise exception 'Не больше трёх пунктов'; end if;
  insert into public.sat_feedback (student_id, subject, strengths, growth, updated_by, author_name, updated_at)
  values (p_student, p_subject, s, g, auth.uid(), coalesce((select full_name from public.staff_members where user_id = auth.uid()), ''), now())
  on conflict (student_id, subject) do update
    set strengths = excluded.strengths, growth = excluded.growth, updated_by = excluded.updated_by,
        author_name = excluded.author_name, updated_at = now();
end;
$$;

-- Учителя групп ученика (для расписания: «Math · Ануар ұстаз»)
create or replace function public.my_sat_teachers()
returns table (group_id uuid, user_id uuid, full_name text, subject text)
language sql stable security definer set search_path = public as $$
  select gs.group_id, gs.user_id, coalesce(sm.full_name, ''), gs.subject
  from public.enrollments e
  join public.group_staff gs on gs.group_id = e.group_id and gs.role = 'teacher'
    and gs.starts_on <= current_date and (gs.ends_on is null or gs.ends_on >= current_date)
  left join public.staff_members sm on sm.user_id = gs.user_id
  where e.student_id = public.current_user_student_id() and e.ends_on is null;
$$;
revoke execute on function public.my_sat_teachers() from public, anon;
grant execute on function public.my_sat_teachers() to authenticated;

revoke execute on function public.can_write_sat_feedback(uuid, text) from public, anon;
revoke execute on function public.sat_feedback_save(uuid, text, text[], text[]) from public, anon;
grant execute on function public.can_write_sat_feedback(uuid, text) to authenticated;
grant execute on function public.sat_feedback_save(uuid, text, text[], text[]) to authenticated;

notify pgrst, 'reload schema';
