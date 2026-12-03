-- TODAY Scholars — Домашка менторства: задания ученикам и группам, сдача (ссылка, файл, ответ), подтверждение на встрече.
-- Группы менторства (1 гр, 2 гр, 3 гр…) — это обычные группы курса «Менторство»; ученик в группе = его зачисление на менторство.
-- Файл можно запускать повторно. Откат — rollback-homework.sql.

-- 1) Группы менторства: создаёт и наполняет ментор (обычные права на группы — только у SAT и руководителя)
create or replace function public.hw_save_group(p_id uuid, p_name text, p_archived boolean default false)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id;
begin
  if not (public.is_admin() or public.is_head()) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'Укажите название группы';
  end if;
  if v_id is null then
    insert into public.groups (course_id, name) values ('mentoring', btrim(p_name)) returning id into v_id;
  else
    update public.groups set name = btrim(p_name), archived = coalesce(p_archived, false)
    where id = v_id and course_id = 'mentoring';
    if not found then raise exception 'Группа не найдена'; end if;
    if coalesce(p_archived, false) then
      update public.enrollments set group_id = null where group_id = v_id and course_id = 'mentoring';
    end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.hw_save_group(uuid, text, boolean) from public, anon;
grant execute on function public.hw_save_group(uuid, text, boolean) to authenticated;

create or replace function public.hw_set_student_group(p_student uuid, p_group uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not (public.is_admin() or public.is_head()) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if p_group is not null and not exists (
    select 1 from public.groups g where g.id = p_group and g.course_id = 'mentoring' and not g.archived
  ) then
    raise exception 'Группа не найдена';
  end if;
  update public.enrollments set group_id = p_group
  where student_id = p_student and course_id = 'mentoring' and ends_on is null;
  if not found then
    insert into public.enrollments (student_id, course_id, group_id, created_by)
    values (p_student, 'mentoring', p_group, auth.uid());
  end if;
end;
$$;
revoke execute on function public.hw_set_student_group(uuid, uuid) from public, anon;
grant execute on function public.hw_set_student_group(uuid, uuid) to authenticated;

-- 2) Задания и их выполнение каждым учеником
create table if not exists public.homework_assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  description text not null default '',
  resource_url text not null default '',
  -- раздел сайта, где делается задание (кнопка «Открыть»): none | essay | goals | activity | project | book | deadline | vision
  section text not null default 'none'
    check (section in ('none', 'essay', 'goals', 'activity', 'project', 'book', 'deadline', 'vision')),
  due_date date,
  group_ids uuid[] not null default '{}',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.homework_items (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.homework_assignments (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  due_date date,
  -- отметка ученика
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'partial', 'done')),
  answer text not null default '',
  links jsonb not null default '[]'::jsonb,
  files jsonb not null default '[]'::jsonb,
  student_note text not null default '',
  submitted_at timestamptz,
  -- подтверждение ментора на встрече
  mentor_mark text check (mentor_mark in ('done', 'partial', 'not_done')),
  mentor_comment text not null default '',
  meeting_id uuid references public.meetings (id) on delete set null,
  marked_at timestamptz,
  carry_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, student_id)
);
create index if not exists homework_items_student_idx on public.homework_items (student_id);
create index if not exists homework_items_meeting_idx on public.homework_items (meeting_id);

drop trigger if exists homework_assignments_set_updated_at on public.homework_assignments;
create trigger homework_assignments_set_updated_at before update on public.homework_assignments
for each row execute function public.set_updated_at();
drop trigger if exists homework_items_set_updated_at on public.homework_items;
create trigger homework_items_set_updated_at before update on public.homework_items
for each row execute function public.set_updated_at();

-- Шаблоны заданий ментора
create table if not exists public.homework_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  description text not null default '',
  resource_url text not null default '',
  section text not null default 'none'
    check (section in ('none', 'essay', 'goals', 'activity', 'project', 'book', 'deadline', 'vision')),
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
insert into public.homework_templates (title, description, section, sort)
select * from (values
  ('Эссе 250–300 слов', 'Выбери тему из 100 тем, напиши эссе на 250–300 слов и сдай на сайте.', 'essay', 1),
  ('3 цели в Vision Map', 'Впиши минимум 3 цели на год: учёба и не только.', 'vision', 2),
  ('Найти олимпиаду или конкурс', 'Выбери олимпиаду или конкурс в ленте возможностей и добавь в свои дедлайны.', 'deadline', 3),
  ('Добавить достижение или активность', 'Добавь олимпиаду, конкурс, кружок, спорт или награду в «Академическую активность».', 'activity', 4),
  ('Шаг по проекту', 'Сделай следующий этап своего проекта и приложи результат (фото, презентация, ссылка).', 'project', 5),
  ('Прочитать главы книги', 'Прочитай главы, напиши 3–5 предложений: что запомнилось и что возьмёшь себе.', 'book', 6)
) as t(title, description, section, sort)
where not exists (select 1 from public.homework_templates);

-- Оценка «выполнение» за встречу: из отметок ✓ / ½ / ✗ по заданиям, 0–10
alter table public.meetings add column if not exists hw_completion numeric(3, 1)
  check (hw_completion between 0 and 10);

-- 3) Права
alter table public.homework_assignments enable row level security;
alter table public.homework_items enable row level security;
alter table public.homework_templates enable row level security;

drop policy if exists hw_assignments_select on public.homework_assignments;
create policy hw_assignments_select on public.homework_assignments for select to authenticated
using (
  public.is_admin() or public.is_head()
  or exists (select 1 from public.homework_items i where i.assignment_id = homework_assignments.id and i.student_id = public.current_user_student_id())
);
drop policy if exists hw_assignments_write on public.homework_assignments;
create policy hw_assignments_write on public.homework_assignments for all to authenticated
using (public.is_admin() or public.is_head()) with check (public.is_admin() or public.is_head());

drop policy if exists hw_items_select on public.homework_items;
create policy hw_items_select on public.homework_items for select to authenticated
using (public.is_admin() or public.is_head() or student_id = public.current_user_student_id());
drop policy if exists hw_items_insert on public.homework_items;
create policy hw_items_insert on public.homework_items for insert to authenticated
with check (public.is_admin() or public.is_head());
drop policy if exists hw_items_delete on public.homework_items;
create policy hw_items_delete on public.homework_items for delete to authenticated
using (public.is_admin() or public.is_head());
drop policy if exists hw_items_update on public.homework_items;
create policy hw_items_update on public.homework_items for update to authenticated
using (public.is_admin() or public.is_head() or student_id = public.current_user_student_id())
with check (public.is_admin() or public.is_head() or student_id = public.current_user_student_id());

drop policy if exists hw_templates_all on public.homework_templates;
create policy hw_templates_all on public.homework_templates for all to authenticated
using (public.is_admin() or public.is_head()) with check (public.is_admin() or public.is_head());

grant select, insert, update, delete on public.homework_assignments, public.homework_items, public.homework_templates to authenticated;

-- Ученик меняет только свою отметку и сдачу; срок, подтверждение и комментарий ментора — только ментор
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
drop trigger if exists homework_items_rights on public.homework_items;
create trigger homework_items_rights before update on public.homework_items
for each row execute function public.enforce_homework_item_rights();

-- 4) Назначить: одно задание — выбранным группам и ученикам сразу
create or replace function public.hw_assign(
  p_title text, p_description text, p_resource_url text, p_section text, p_due date,
  p_group_ids uuid[], p_student_ids uuid[]
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if not (public.is_admin() or public.is_head()) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  insert into public.homework_assignments (title, description, resource_url, section, due_date, group_ids)
  values (btrim(p_title), coalesce(p_description, ''), btrim(coalesce(p_resource_url, '')), coalesce(nullif(p_section, ''), 'none'),
          p_due, coalesce(p_group_ids, '{}'))
  returning id into v_id;

  insert into public.homework_items (assignment_id, student_id, due_date)
  select v_id, s.sid, p_due
  from (
    select e.student_id sid from public.enrollments e
    join public.students st on st.id = e.student_id and coalesce(st.status, 'active') <> 'paused'
    where e.course_id = 'mentoring' and e.ends_on is null and e.group_id = any(coalesce(p_group_ids, '{}'))
    union
    select unnest(coalesce(p_student_ids, '{}'))
  ) s
  on conflict (assignment_id, student_id) do nothing;

  if not exists (select 1 from public.homework_items where assignment_id = v_id) then
    raise exception 'Выберите группу или учеников';
  end if;
  return v_id;
end;
$$;
revoke execute on function public.hw_assign(text, text, text, text, date, uuid[], uuid[]) from public, anon;
grant execute on function public.hw_assign(text, text, text, text, date, uuid[], uuid[]) to authenticated;

-- 5) Встреча: ✓ / ½ / ✗ по заданиям. Несделанное переносится (новый срок, «перенесено N раз»),
-- оценка «выполнение» за встречу = (✓ + ½·0.5) / отмечено × 10.
create or replace function public.hw_mark_items(p_meeting uuid, p_marks jsonb, p_carry_due date)
returns numeric
language plpgsql security definer set search_path = public
as $$
declare
  v_student uuid;
  m jsonb;
  v_item public.homework_items;
  v_mark text;
  v_score numeric;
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
    -- снять прошлый перенос, если задание уже отмечали на этой же встрече
    if v_item.meeting_id = p_meeting and v_item.mentor_mark in ('partial', 'not_done') then
      v_item.carry_count := greatest(0, v_item.carry_count - 1);
    end if;
    if v_mark is null then
      if v_item.meeting_id = p_meeting then
        update public.homework_items
          set mentor_mark = null, meeting_id = null, marked_at = null, carry_count = v_item.carry_count
          where id = v_item.id;
      end if;
    else
      update public.homework_items set
        mentor_mark = v_mark,
        meeting_id = p_meeting,
        marked_at = now(),
        carry_count = v_item.carry_count + case when v_mark in ('partial', 'not_done') then 1 else 0 end,
        due_date = case when v_mark in ('partial', 'not_done') then coalesce(p_carry_due, v_item.due_date) else v_item.due_date end,
        status = case
          when v_mark = 'done' then 'done'
          when v_mark = 'partial' then 'in_progress'
          else 'todo' end
        where id = v_item.id;
    end if;
  end loop;

  select round(avg(case mentor_mark when 'done' then 10 when 'partial' then 5 else 0 end), 1)
    into v_score from public.homework_items where meeting_id = p_meeting;
  update public.meetings set hw_completion = v_score where id = p_meeting;
  perform public.recalc_student_meeting_scores(v_student);
  return v_score;
end;
$$;
revoke execute on function public.hw_mark_items(uuid, jsonb, date) from public, anon;
grant execute on function public.hw_mark_items(uuid, jsonb, date) to authenticated;

-- Балл «Задания» ученика: среднее по встречам из понимания, качества и выполнения (что есть), ×10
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
      (coalesce(hw_understanding, 0) + coalesce(hw_quality, 0) + coalesce(hw_completion, 0))
      / ((hw_understanding is not null)::int + (hw_quality is not null)::int + (hw_completion is not null)::int)
    ) * 10
    into v_assignments
    from public.meetings
    where student_id = p_student_id
      and (hw_understanding is not null or hw_quality is not null or hw_completion is not null);

  update public.students
  set attendance_score = coalesce(round(v_attendance)::int, attendance_score),
      assignments_score = coalesce(round(v_assignments)::int, assignments_score)
  where id = p_student_id;
end;
$$;

-- 6) Родителю: задания ребёнка без ответов и заметок
create or replace function public.get_homework_by_parent_token(p_token text)
returns table (
  id uuid, title text, due_date date, status text, mentor_mark text, carry_count integer,
  submitted_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select i.id, a.title, i.due_date, i.status, i.mentor_mark, i.carry_count, i.submitted_at, i.created_at
  from public.homework_items i
  join public.homework_assignments a on a.id = i.assignment_id
  join public.students s on s.id = i.student_id
  where p_token is not null and length(p_token) > 0 and s.parent_access_token = p_token
  order by i.created_at desc
  limit 200;
$$;
grant execute on function public.get_homework_by_parent_token(text) to anon, authenticated;

-- 7) Файлы сдачи: закрытое хранилище, папка = id ученика
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('homework', 'homework', false, 20971520, null)
on conflict (id) do update set public = false, file_size_limit = 20971520;

drop policy if exists "homework_read" on storage.objects;
create policy "homework_read" on storage.objects for select to authenticated
using (
  bucket_id = 'homework'
  and (public.is_admin() or public.is_head() or (storage.foldername(name))[1] = public.current_user_student_id()::text)
);
drop policy if exists "homework_insert" on storage.objects;
create policy "homework_insert" on storage.objects for insert to authenticated
with check (
  bucket_id = 'homework'
  and (public.is_admin() or public.is_head() or (storage.foldername(name))[1] = public.current_user_student_id()::text)
);
drop policy if exists "homework_delete" on storage.objects;
create policy "homework_delete" on storage.objects for delete to authenticated
using (
  bucket_id = 'homework'
  and (public.is_admin() or public.is_head() or (storage.foldername(name))[1] = public.current_user_student_id()::text)
);

notify pgrst, 'reload schema';
