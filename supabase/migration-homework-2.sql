-- TODAY Scholars — Домашка: оценка по 5-балльной шкале.
-- На встрече у каждого задания: ✗ (не сделал) или 1–5 (сделал, цифра — качество).
-- За встречу: «количество» = доля сделанного × 5, «качество» = среднее 1–5 по сделанным, итог = среднее двух.
-- Старые оценки (понимание/качество по 10) остаются; в общем балле переводятся в 5-балльную делением на 2.
-- Файл можно запускать повторно. Откат — rollback-homework-2.sql.

alter table public.homework_items add column if not exists quality smallint check (quality between 1 and 5);
alter table public.meetings add column if not exists hw_amount numeric(2, 1) check (hw_amount between 0 and 5);
alter table public.meetings add column if not exists hw_quality5 numeric(2, 1) check (hw_quality5 between 1 and 5);

-- Ученик не меняет оценку качества
create or replace function public.enforce_homework_item_rights()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status in ('partial', 'done') then
    new.submitted_at := now();
  elsif new.status in ('todo', 'in_progress') then
    new.submitted_at := null;
  end if;
  if auth.uid() is null or public.is_admin() or public.is_head() then
    return new;
  end if;
  if new.assignment_id is distinct from old.assignment_id
     or new.student_id is distinct from old.student_id
     or new.due_date is distinct from old.due_date
     or new.mentor_mark is distinct from old.mentor_mark
     or new.quality is distinct from old.quality
     or new.mentor_comment is distinct from old.mentor_comment
     or new.meeting_id is distinct from old.meeting_id
     or new.marked_at is distinct from old.marked_at
     or new.carry_count is distinct from old.carry_count then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if old.mentor_mark = 'done' then
    raise exception 'Задание уже принято на встрече' using errcode = '42501';
  end if;
  if jsonb_typeof(new.links) <> 'array' or jsonb_array_length(new.links) > 10
     or jsonb_typeof(new.files) <> 'array' or jsonb_array_length(new.files) > 10
     or length(new.answer) > 20000 or length(new.student_note) > 2000 then
    raise exception 'Слишком много данных в сдаче';
  end if;
  return new;
end;
$$;

-- Отметки встречи: p_marks = [{id, mark: 'done'|'not_done'|null, quality: 1–5}]
create or replace function public.hw_mark_items(p_meeting uuid, p_marks jsonb, p_carry_due date)
returns numeric
language plpgsql security definer set search_path = public
as $$
declare
  v_student uuid;
  m jsonb;
  v_item public.homework_items;
  v_mark text;
  v_quality smallint;
  v_amount numeric;
  v_q5 numeric;
begin
  if not (public.is_admin() or public.is_head()) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  select student_id into v_student from public.meetings where id = p_meeting;
  if v_student is null then raise exception 'Встреча не найдена'; end if;

  for m in select * from jsonb_array_elements(coalesce(p_marks, '[]'::jsonb)) loop
    select * into v_item from public.homework_items
      where id = (m ->> 'id')::uuid and student_id = v_student for update;
    if not found then continue; end if;
    v_mark := nullif(m ->> 'mark', '');
    v_quality := case when v_mark = 'done' then least(5, greatest(1, coalesce((m ->> 'quality')::int, 3)))::smallint end;
    if v_item.meeting_id = p_meeting and v_item.mentor_mark in ('partial', 'not_done') then
      v_item.carry_count := greatest(0, v_item.carry_count - 1);
    end if;
    if v_mark is null then
      if v_item.meeting_id = p_meeting then
        update public.homework_items
          set mentor_mark = null, quality = null, meeting_id = null, marked_at = null, carry_count = v_item.carry_count
          where id = v_item.id;
      end if;
    else
      update public.homework_items set
        mentor_mark = v_mark,
        quality = v_quality,
        meeting_id = p_meeting,
        marked_at = now(),
        carry_count = v_item.carry_count + case when v_mark in ('partial', 'not_done') then 1 else 0 end,
        due_date = case when v_mark in ('partial', 'not_done') then coalesce(p_carry_due, v_item.due_date) else v_item.due_date end,
        status = case when v_mark = 'done' then 'done' else 'todo' end
        where id = v_item.id;
    end if;
  end loop;

  select round(5.0 * count(*) filter (where mentor_mark = 'done') / nullif(count(*), 0), 1),
         round(avg(quality) filter (where mentor_mark = 'done'), 1)
    into v_amount, v_q5
    from public.homework_items where meeting_id = p_meeting;
  update public.meetings set hw_amount = v_amount, hw_quality5 = v_q5, hw_completion = null where id = p_meeting;
  perform public.recalc_student_meeting_scores(v_student);
  return case when v_amount is null then null else round((v_amount + coalesce(v_q5, v_amount)) / case when v_q5 is null then 1 else 2 end, 1) end;
end;
$$;
revoke execute on function public.hw_mark_items(uuid, jsonb, date) from public, anon;
grant execute on function public.hw_mark_items(uuid, jsonb, date) to authenticated;

-- Балл «Выполнение заданий» (0–100): по встречам итог домашки из 5 × 20.
-- Новые встречи — среднее количества и качества; старые — среднее понимания, качества и выполнения (по 10) ÷ 2.
create or replace function public.recalc_student_meeting_scores(p_student_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_attendance numeric;
  v_assignments numeric;
begin
  select avg(case attendance when 'present' then 100 when 'late' then 50 else 0 end)
    into v_attendance
    from public.meetings
    where student_id = p_student_id and attendance is not null;

  select avg(
      case when hw_amount is not null then
        (hw_amount + coalesce(hw_quality5, hw_amount)) / case when hw_quality5 is null then 1 else 2 end
      else
        (coalesce(hw_understanding, 0) + coalesce(hw_quality, 0) + coalesce(hw_completion, 0))
        / ((hw_understanding is not null)::int + (hw_quality is not null)::int + (hw_completion is not null)::int) / 2.0
      end
    ) * 20
    into v_assignments
    from public.meetings
    where student_id = p_student_id
      and (hw_amount is not null or hw_understanding is not null or hw_quality is not null or hw_completion is not null);

  update public.students
  set attendance_score = coalesce(round(v_attendance)::int, attendance_score),
      assignments_score = coalesce(round(v_assignments)::int, assignments_score)
  where id = p_student_id;
end;
$$;

-- Родителю: и оценка качества
drop function if exists public.get_homework_by_parent_token(text);
create or replace function public.get_homework_by_parent_token(p_token text)
returns table (
  id uuid, title text, due_date date, status text, mentor_mark text, quality smallint, carry_count integer,
  submitted_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select i.id, a.title, i.due_date, i.status, i.mentor_mark, i.quality, i.carry_count, i.submitted_at, i.created_at
  from public.homework_items i
  join public.homework_assignments a on a.id = i.assignment_id
  join public.students s on s.id = i.student_id
  where p_token is not null and length(p_token) > 0 and s.parent_access_token = p_token
  order by i.created_at desc
  limit 200;
$$;
grant execute on function public.get_homework_by_parent_token(text) to anon, authenticated;

notify pgrst, 'reload schema';
