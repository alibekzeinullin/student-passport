-- Digital Passport TODAY Scholars — SAT, этап 10: вступительный экзамен в свободном формате
-- (ученик может прийти с SAT 1350 или написать пробный «17/20», «12/14»). Старые поля Verbal/Math остаются.
-- Файл можно запускать повторно. Откат — rollback-sat-10.sql.

alter table public.students add column if not exists entrance_result text not null default '';

drop function if exists public.set_student_entrance(uuid, date, text, text);
create or replace function public.set_student_entrance(p_student uuid, p_date date, p_result text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_head() or public.can_edit_sat_student(p_student)) then
    raise exception 'Нет прав' using errcode = '42501';
  end if;
  update public.students set entrance_date = p_date, entrance_result = left(coalesce(trim(p_result), ''), 200),
    entrance_note = left(coalesce(p_note, ''), 1000)
  where id = p_student;
end;
$$;
revoke execute on function public.set_student_entrance(uuid, date, text, text) from public, anon;
grant execute on function public.set_student_entrance(uuid, date, text, text) to authenticated;

-- прежние баллы Verbal/Math (если вносили) переносим в текст
update public.students set entrance_result = (entrance_verbal + entrance_math)::text || ' (Verbal ' || entrance_verbal || ', Math ' || entrance_math || ')'
where entrance_result = '' and entrance_verbal is not null and entrance_math is not null;

notify pgrst, 'reload schema';
