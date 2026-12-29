-- TODAY Scholars — SAT: раздел «Материалы»
-- База уроков (material_bases → material_lessons → material_files) хранится один раз, без дат и групп.
-- Группе база выдаётся планом (group_material_plans); уроки сами встают на занятия расписания (lesson_materials),
-- отменённое занятие пропускается, тема переходит на следующее. Ученик видит урок, только когда он открыт
-- (в начале / после занятия / вручную); домашка урока открывается после занятия, срок — следующее занятие предмета.
-- Домашки на сайте можно сдать и после срока — с пометкой «поздно»; ответы видит только тот, кто сдал.
-- Файл можно запускать повторно. Откат — rollback-sat-materials.sql.

-- 1) Таблицы -----------------------------------------------------------------------------------------
create table if not exists public.material_bases (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  subject text not null check (subject in ('verbal', 'math')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.material_lessons (
  id uuid primary key default gen_random_uuid(),
  base_id uuid not null references public.material_bases (id) on delete cascade,
  position integer not null default 1,
  topic text not null default '',
  homework_test_id uuid references public.online_tests (id) on delete set null,
  homework_ready boolean not null default false,   -- учитель проверил тест: можно выдавать ученикам
  pass_pct smallint not null default 60 check (pass_pct between 0 and 100),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists material_lessons_base_idx on public.material_lessons (base_id, position);
create table if not exists public.material_files (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.material_lessons (id) on delete cascade,
  kind text not null check (kind in ('slides', 'task', 'homework')),  -- homework — исходник домашки, ученикам не виден
  title text not null default '',
  path text not null unique,
  mime text not null default '',
  size_bytes integer not null default 0,
  pages integer,
  created_at timestamptz not null default now()
);
create index if not exists material_files_lesson_idx on public.material_files (lesson_id);
create table if not exists public.group_material_plans (
  group_id uuid not null references public.groups (id) on delete cascade,
  subject text not null check (subject in ('verbal', 'math')),
  base_id uuid not null references public.material_bases (id) on delete cascade,
  start_id uuid references public.material_lessons (id) on delete set null,  -- с какого урока начать
  starts_on date not null,                                                    -- с какого занятия
  open_mode text not null default 'start' check (open_mode in ('start', 'end', 'manual')),
  updated_at timestamptz not null default now(),
  primary key (group_id, subject)
);
create table if not exists public.lesson_materials (
  lesson_id uuid primary key references public.lessons (id) on delete cascade,
  material_id uuid references public.material_lessons (id) on delete cascade,  -- null + pinned = «без материалов»
  pinned boolean not null default false,
  opened_at timestamptz
);
create index if not exists lesson_materials_material_idx on public.lesson_materials (material_id);

-- Домашки, которые выдал раздел «Материалы»: предмет, занятие; срок, который учитель поменял сам, не трогаем
alter table public.test_assignments add column if not exists auto_subject text check (auto_subject in ('verbal', 'math'));
alter table public.test_assignments add column if not exists lesson_id uuid references public.lessons (id) on delete set null;
alter table public.test_assignments add column if not exists deadline_manual boolean not null default false;

-- 2) Помощники -----------------------------------------------------------------------------------------
create or replace function public.lesson_subject(p_title text)
returns text language sql immutable set search_path = public as $$
  select case
    when lower(coalesce(p_title, '')) ~ '(math|мат)' then 'math'
    when lower(coalesce(p_title, '')) ~ '(verbal|вербал|reading|writing|r&w|english|англ|grammar|граммат)' then 'verbal'
  end;
$$;
create or replace function public.lesson_start_at(p_date date, p_time time)
returns timestamptz language sql immutable set search_path = public as $$ select (p_date + p_time) at time zone 'Asia/Almaty'; $$;
-- когда урок открывается ученикам (null — не открывается сам)
create or replace function public.material_opens_at(p_start timestamptz, p_min integer, p_opened timestamptz, p_mode text)
returns timestamptz language sql immutable set search_path = public as $$
  select least(p_opened, case coalesce(p_mode, 'start') when 'start' then p_start when 'end' then p_start + make_interval(mins => p_min) end);
$$;
revoke execute on function public.lesson_subject(text) from public, anon;
revoke execute on function public.lesson_start_at(date, time) from public, anon;
revoke execute on function public.material_opens_at(timestamptz, integer, timestamptz, text) from public, anon;
grant execute on function public.lesson_subject(text), public.lesson_start_at(date, time), public.material_opens_at(timestamptz, integer, timestamptz, text) to authenticated;

-- 3) Расстановка уроков базы по занятиям группы ------------------------------------------------------------
-- Прошедшие, закреплённые и открытые раньше занятия не меняются; остальные идут по порядку после них.
-- p_backfill — заполнить и прошедшие занятия (при выдаче плана задним числом).
create or replace function public.sync_group_materials(p_group uuid, p_subject text, p_backfill boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare pl record; r record; ids uuid[]; cur integer; n integer; v_i integer;
begin
  perform pg_advisory_xact_lock(hashtext('materials:' || p_group::text || p_subject));
  select * into pl from public.group_material_plans where group_id = p_group and subject = p_subject;
  if not found then
    delete from public.lesson_materials lm using public.lessons l
    where l.id = lm.lesson_id and l.group_id = p_group and public.lesson_subject(l.title) = p_subject
      and not lm.pinned and lm.opened_at is null and public.lesson_start_at(l.lesson_date, l.starts_at) > now();
  else
    select array_agg(id order by position, created_at, id) into ids from public.material_lessons where base_id = pl.base_id;
    n := coalesce(array_length(ids, 1), 0);
    cur := coalesce(array_position(ids, pl.start_id), 1) - 1;
    delete from public.lesson_materials lm using public.lessons l
    where l.id = lm.lesson_id and l.group_id = p_group and public.lesson_subject(l.title) = p_subject
      and l.status = 'cancelled' and public.lesson_start_at(l.lesson_date, l.starts_at) > now() - interval '1 day';
    for r in
      select l.id, public.lesson_start_at(l.lesson_date, l.starts_at) as at, lm.lesson_id as linked, lm.material_id, lm.pinned, lm.opened_at
      from public.lessons l left join public.lesson_materials lm on lm.lesson_id = l.id
      where l.group_id = p_group and l.kind = 'lesson' and l.status = 'planned' and l.lesson_date >= pl.starts_on
        and public.lesson_subject(l.title) = p_subject
      order by l.lesson_date, l.starts_at, l.id
    loop
      if r.linked is not null and (r.pinned or r.at <= now() or r.opened_at is not null) then
        v_i := array_position(ids, r.material_id);
        if v_i is not null then cur := v_i; end if;
      elsif r.at <= now() - interval '1 day' and not p_backfill then
        null;  -- давнее занятие без материалов само не заполняем
      elsif cur < n then
        cur := cur + 1;
        if r.linked is null then
          insert into public.lesson_materials (lesson_id, material_id) values (r.id, ids[cur]);
        elsif r.material_id is distinct from ids[cur] then
          update public.lesson_materials set material_id = ids[cur] where lesson_id = r.id;
        end if;
      elsif r.linked is not null then
        delete from public.lesson_materials where lesson_id = r.id;
      end if;
    end loop;
  end if;
  perform public.sync_group_material_homework(p_group, p_subject);
end;
$$;

-- Домашки уроков → назначения группе (открыть после занятия, сдать к следующему занятию предмета)
create or replace function public.sync_group_material_homework(p_group uuid, p_subject text)
returns void language plpgsql security definer set search_path = public as $$
declare v_mode text; r record; v_keep uuid[] := '{}';
begin
  select open_mode into v_mode from public.group_material_plans where group_id = p_group and subject = p_subject;
  v_mode := coalesce(v_mode, 'start');
  for r in
    select x.* from (
      select distinct on (m.homework_test_id) m.homework_test_id as test_id, m.pass_pct, l.id as lesson_id, z.at,
        z.at + make_interval(mins => l.duration_min) as ends_at, lm.opened_at,
        coalesce((
          select min(public.lesson_start_at(k.lesson_date, k.starts_at)) from public.lessons k
          where k.group_id = p_group and k.kind = 'lesson' and k.status = 'planned' and public.lesson_subject(k.title) = p_subject
            and public.lesson_start_at(k.lesson_date, k.starts_at) > z.at
        ), z.at + interval '3 days') as closes_at
      from public.lesson_materials lm
      join public.lessons l on l.id = lm.lesson_id and l.group_id = p_group and public.lesson_subject(l.title) = p_subject
      join public.material_lessons m on m.id = lm.material_id and m.homework_ready and m.homework_test_id is not null
      cross join lateral (select public.lesson_start_at(l.lesson_date, l.starts_at) as at) z
      order by m.homework_test_id, z.at desc
    ) x
  loop
    if v_mode = 'manual' and r.opened_at is null then continue; end if;
    v_keep := v_keep || r.test_id;
    -- урок давно прошёл: новую домашку с истёкшим сроком не выдаём
    if r.closes_at <= now() and not exists (select 1 from public.test_assignments a where a.test_id = r.test_id and a.group_id = p_group) then continue; end if;
    insert into public.test_assignments (test_id, group_id, opens_at, closes_at, gated, review_open, pass_pct, auto_subject, lesson_id)
    values (r.test_id, p_group, greatest(r.ends_at, case when v_mode = 'manual' then r.opened_at end), r.closes_at, false, false, r.pass_pct, p_subject, r.lesson_id)
    on conflict (test_id, group_id) do update set
      lesson_id = excluded.lesson_id,
      auto_subject = excluded.auto_subject,
      -- домашку, выданную вручную до этого, не передвигаем
      deadline_manual = test_assignments.deadline_manual or test_assignments.auto_subject is null,
      opens_at = case when test_assignments.auto_subject is null or test_assignments.opens_at <= now() then test_assignments.opens_at else excluded.opens_at end,
      closes_at = case when test_assignments.auto_subject is null or test_assignments.deadline_manual or test_assignments.closes_at <= now()
                       then test_assignments.closes_at else excluded.closes_at end;
  end loop;
  -- урок убрали с занятия, а решать ещё никто не начал — назначение не нужно
  delete from public.test_assignments a
  where a.group_id = p_group and a.auto_subject = p_subject and not (a.test_id = any (v_keep))
    and not exists (select 1 from public.test_attempts t where t.assignment_id = a.id);
end;
$$;
revoke execute on function public.sync_group_materials(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.sync_group_material_homework(uuid, text) from public, anon, authenticated;

-- Изменилось расписание — уроки сдвигаются сами
create or replace function public.materials_after_lessons()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select distinct p.group_id, p.subject from changed c join public.group_material_plans p on p.group_id = c.group_id loop
    perform public.sync_group_materials(r.group_id, r.subject);
  end loop;
  return null;
end;
$$;
drop trigger if exists lessons_materials_ins on public.lessons;
create trigger lessons_materials_ins after insert on public.lessons referencing new table as changed for each statement execute function public.materials_after_lessons();
drop trigger if exists lessons_materials_upd on public.lessons;
create trigger lessons_materials_upd after update on public.lessons referencing new table as changed for each statement execute function public.materials_after_lessons();
drop trigger if exists lessons_materials_del on public.lessons;
create trigger lessons_materials_del after delete on public.lessons referencing old table as changed for each statement execute function public.materials_after_lessons();

-- Изменилась база — планы групп и домашки обновляются
create or replace function public.materials_after_base()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select distinct x.group_id, x.subject from (
      select p.group_id, p.subject from changed c join public.group_material_plans p on p.base_id = c.base_id
      union
      select l.group_id, public.lesson_subject(l.title) from changed c
        join public.lesson_materials lm on lm.material_id = c.id join public.lessons l on l.id = lm.lesson_id
    ) x where x.subject is not null
  loop
    perform public.sync_group_materials(r.group_id, r.subject);
  end loop;
  return null;
end;
$$;
drop trigger if exists material_lessons_ins on public.material_lessons;
create trigger material_lessons_ins after insert on public.material_lessons referencing new table as changed for each statement execute function public.materials_after_base();
drop trigger if exists material_lessons_upd on public.material_lessons;
create trigger material_lessons_upd after update on public.material_lessons referencing new table as changed for each statement execute function public.materials_after_base();
drop trigger if exists material_lessons_del on public.material_lessons;
create trigger material_lessons_del after delete on public.material_lessons referencing old table as changed for each statement execute function public.materials_after_base();
revoke execute on function public.materials_after_lessons() from public, anon, authenticated;
revoke execute on function public.materials_after_base() from public, anon, authenticated;

-- 4) Права: базу ведёт команда SAT; удалить базу — автор или руководитель; ученики в таблицы не ходят ----------
alter table public.material_bases enable row level security;
alter table public.material_lessons enable row level security;
alter table public.material_files enable row level security;
alter table public.group_material_plans enable row level security;
alter table public.lesson_materials enable row level security;
drop policy if exists material_bases_select on public.material_bases;
create policy material_bases_select on public.material_bases for select to authenticated using (public.is_sat_team());
drop policy if exists material_bases_insert on public.material_bases;
create policy material_bases_insert on public.material_bases for insert to authenticated with check (public.is_sat_team());
drop policy if exists material_bases_update on public.material_bases;
create policy material_bases_update on public.material_bases for update to authenticated using (public.is_sat_team()) with check (public.is_sat_team());
drop policy if exists material_bases_delete on public.material_bases;
create policy material_bases_delete on public.material_bases for delete to authenticated using (public.can_manage_sat() or (created_by = auth.uid() and public.is_sat_team()));
drop policy if exists material_lessons_all on public.material_lessons;
create policy material_lessons_all on public.material_lessons for all to authenticated using (public.is_sat_team()) with check (public.is_sat_team());
drop policy if exists material_files_all on public.material_files;
create policy material_files_all on public.material_files for all to authenticated using (public.is_sat_team()) with check (public.is_sat_team());
drop policy if exists group_material_plans_select on public.group_material_plans;
create policy group_material_plans_select on public.group_material_plans for select to authenticated using (public.is_sat_team());
drop policy if exists lesson_materials_select on public.lesson_materials;
create policy lesson_materials_select on public.lesson_materials for select to authenticated using (public.is_sat_team());
revoke all on public.material_bases, public.material_lessons, public.material_files, public.group_material_plans, public.lesson_materials from anon, authenticated;
grant select, insert, update, delete on public.material_bases, public.material_lessons, public.material_files to authenticated;
grant select on public.group_material_plans, public.lesson_materials to authenticated;

-- 5) Файлы -------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('materials', 'materials', false, 52428800, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Ученик читает файл, только если урок открыт его группе; исходник домашки — никогда
create or replace function public.can_read_material(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_sat_team() or exists (
    select 1 from public.material_files f
    join public.lesson_materials lm on lm.material_id = f.lesson_id
    join public.lessons l on l.id = lm.lesson_id
    join public.enrollments e on e.group_id = l.group_id and e.ends_on is null and e.student_id = public.current_user_student_id()
    left join public.group_material_plans p on p.group_id = l.group_id and p.subject = public.lesson_subject(l.title)
    where f.path = p_path and f.kind <> 'homework'
      and public.material_opens_at(public.lesson_start_at(l.lesson_date, l.starts_at), l.duration_min, lm.opened_at, p.open_mode) <= now()
  );
$$;
revoke execute on function public.can_read_material(text) from public, anon;
grant execute on function public.can_read_material(text) to authenticated;
drop policy if exists "materials_read" on storage.objects;
create policy "materials_read" on storage.objects for select to authenticated using (bucket_id = 'materials' and public.can_read_material(name));
drop policy if exists "materials_insert" on storage.objects;
create policy "materials_insert" on storage.objects for insert to authenticated with check (bucket_id = 'materials' and public.is_sat_team());
drop policy if exists "materials_delete" on storage.objects;
create policy "materials_delete" on storage.objects for delete to authenticated using (bucket_id = 'materials' and public.is_sat_team());

-- 6) Учитель -------------------------------------------------------------------------------------------------
-- Выдать базу группе. p_base = null — убрать план (прошедшие уроки остаются открытыми)
create or replace function public.save_group_plan(p_group uuid, p_subject text, p_base uuid, p_start uuid, p_from date, p_mode text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_sat_team() and public.can_edit_group(p_group)) then raise exception 'Нет доступа к группе' using errcode = '42501'; end if;
  -- уже открытое остаётся открытым, даже если меняется режим
  update public.lesson_materials lm set opened_at = z.at
  from (
    select l.id, public.material_opens_at(public.lesson_start_at(l.lesson_date, l.starts_at), l.duration_min, x.opened_at, p.open_mode) as at
    from public.lessons l join public.lesson_materials x on x.lesson_id = l.id
    left join public.group_material_plans p on p.group_id = l.group_id and p.subject = p_subject
    where l.group_id = p_group and public.lesson_subject(l.title) = p_subject
  ) z where z.id = lm.lesson_id and z.at <= now() and lm.opened_at is null;
  if p_base is null then
    delete from public.group_material_plans where group_id = p_group and subject = p_subject;
  else
    if not exists (select 1 from public.material_bases where id = p_base and subject = p_subject) then raise exception 'База не подходит к предмету'; end if;
    -- новая выдача: занятия с выбранной даты расставляются заново, кроме закреплённых
    delete from public.lesson_materials lm using public.lessons l
    where l.id = lm.lesson_id and l.group_id = p_group and public.lesson_subject(l.title) = p_subject and l.lesson_date >= p_from and not lm.pinned;
    insert into public.group_material_plans (group_id, subject, base_id, start_id, starts_on, open_mode)
    values (p_group, p_subject, p_base, p_start, p_from, coalesce(p_mode, 'start'))
    on conflict (group_id, subject) do update set base_id = excluded.base_id, start_id = excluded.start_id, starts_on = excluded.starts_on,
      open_mode = excluded.open_mode, updated_at = now();
  end if;
  perform public.sync_group_materials(p_group, p_subject, true);
end;
$$;

-- Другой урок на это занятие ('pin'), без материалов ('none') или как в плане ('auto')
create or replace function public.set_lesson_material(p_lesson uuid, p_action text, p_material uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_group uuid; v_subject text;
begin
  select group_id, public.lesson_subject(title) into v_group, v_subject from public.lessons where id = p_lesson;
  if v_group is null or v_subject is null or not (public.is_sat_team() and public.can_edit_group(v_group)) then raise exception 'Нет доступа к занятию' using errcode = '42501'; end if;
  if p_action = 'auto' then
    delete from public.lesson_materials where lesson_id = p_lesson;
  elsif p_action in ('pin', 'none') then
    if p_action = 'pin' and not exists (
      select 1 from public.material_lessons m join public.material_bases b on b.id = m.base_id where m.id = p_material and b.subject = v_subject
    ) then raise exception 'Урок не найден'; end if;
    insert into public.lesson_materials (lesson_id, material_id, pinned) values (p_lesson, case when p_action = 'pin' then p_material end, true)
    on conflict (lesson_id) do update set material_id = excluded.material_id, pinned = true;
  else
    raise exception 'Неизвестное действие';
  end if;
  perform public.sync_group_materials(v_group, v_subject);
end;
$$;

-- Открыть раньше / закрыть обратно (закрыть можно только то, что ещё не открылось само)
create or replace function public.open_lesson_material(p_lesson uuid, p_open boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_group uuid; v_subject text;
begin
  select group_id, public.lesson_subject(title) into v_group, v_subject from public.lessons where id = p_lesson;
  if v_group is null or not (public.is_sat_team() and public.can_edit_group(v_group)) then raise exception 'Нет доступа к занятию' using errcode = '42501'; end if;
  update public.lesson_materials set opened_at = case when p_open then coalesce(opened_at, now()) end where lesson_id = p_lesson;
  perform public.sync_group_materials(v_group, v_subject);
end;
$$;

-- Занятия группы с материалами и итогом домашки
create or replace function public.group_materials(p_group uuid, p_from date, p_to date)
returns table (
  lesson_id uuid, lesson_date date, starts_at time, status text, subject text, material_id uuid, topic text, pinned boolean, no_material boolean,
  opens_at timestamptz, is_open boolean, early boolean, files jsonb, hw_test_id uuid, hw_ready boolean, assignment_id uuid,
  hw_opens_at timestamptz, hw_closes_at timestamptz, submitted integer, students integer, avg_pct integer, hard integer[]
)
language sql stable security definer set search_path = public as $$
  select l.id, l.lesson_date, l.starts_at, l.status, sj.s, m.id, m.topic, coalesce(lm.pinned, false), coalesce(lm.pinned and lm.material_id is null, false),
    o.at, coalesce(o.at <= now(), false), lm.opened_at is not null and lm.opened_at < public.lesson_start_at(l.lesson_date, l.starts_at),
    (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'title', f.title, 'pages', f.pages) order by f.kind, f.created_at), '[]'::jsonb)
       from public.material_files f where f.lesson_id = m.id and f.kind <> 'homework'),
    m.homework_test_id, coalesce(m.homework_ready, false), a.id, a.opens_at, a.closes_at,
    coalesce(st.n, 0), (select count(*) from public.enrollments e where e.group_id = l.group_id and e.ends_on is null)::integer, st.avg_pct,
    (select array_agg(h.n order by h.n) from (
       select q.n from (
         select row_number() over (order by s.position, tq.position)::integer as n,
           (select count(*) filter (where ans.is_correct)::numeric / nullif(st.n, 0) from public.test_answers ans
              join public.test_attempts t on t.id = ans.attempt_id and t.assignment_id = a.id and t.finished_at is not null where ans.question_id = tq.id) as rate
         from public.test_questions tq join public.test_sections s on s.id = tq.section_id where s.test_id = a.test_id
       ) q where st.n > 0 and q.rate < 0.7 order by q.rate, q.n limit 3) h)
  from public.lessons l
  cross join lateral (select public.lesson_subject(l.title) as s) sj
  left join public.group_material_plans p on p.group_id = l.group_id and p.subject = sj.s
  left join public.lesson_materials lm on lm.lesson_id = l.id
  left join public.material_lessons m on m.id = lm.material_id
  cross join lateral (select case when m.id is not null then
    public.material_opens_at(public.lesson_start_at(l.lesson_date, l.starts_at), l.duration_min, lm.opened_at, p.open_mode) end as at) o
  left join public.test_assignments a on a.test_id = m.homework_test_id and a.group_id = l.group_id
  left join lateral (
    select count(*)::integer as n, round(avg(100.0 * t.score / nullif(t.max_score, 0)))::integer as avg_pct
    from public.test_attempts t where t.assignment_id = a.id and t.finished_at is not null
  ) st on true
  where l.group_id = p_group and l.kind = 'lesson' and sj.s is not null and l.lesson_date between p_from and p_to and public.is_sat_team()
  order by l.lesson_date, l.starts_at;
$$;

-- 7) Ученик: только открытые уроки --------------------------------------------------------------------------------
create or replace function public.my_materials()
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (
    select e.group_id, e.student_id from public.enrollments e where e.student_id = public.current_user_student_id() and e.ends_on is null
  ),
  ls as (
    select l.id, l.lesson_date, l.starts_at, l.group_id, me.student_id, public.lesson_subject(l.title) as subject, m.id as material_id, m.topic, m.homework_test_id,
      public.material_opens_at(public.lesson_start_at(l.lesson_date, l.starts_at), l.duration_min, lm.opened_at, p.open_mode) as at
    from me join public.lessons l on l.group_id = me.group_id
    join public.lesson_materials lm on lm.lesson_id = l.id
    join public.material_lessons m on m.id = lm.material_id
    left join public.group_material_plans p on p.group_id = l.group_id and p.subject = public.lesson_subject(l.title)
  )
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'lesson_id', ls.id, 'date', ls.lesson_date, 'starts_at', ls.starts_at, 'subject', ls.subject, 'topic', ls.topic,
        'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'title', f.title, 'path', f.path, 'mime', f.mime, 'pages', f.pages) order by f.kind, f.created_at), '[]'::jsonb)
                    from public.material_files f where f.lesson_id = ls.material_id and f.kind <> 'homework'),
        'homework', (select jsonb_build_object(
            'assignment_id', a.id, 'closes_at', a.closes_at, 'pass_pct', a.pass_pct,
            'questions', (select count(*) from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = a.test_id),
            'in_progress', exists (select 1 from public.test_attempts t where t.assignment_id = a.id and t.student_id = ls.student_id and t.finished_at is null),
            'score', d.score, 'max', d.max_score, 'late', coalesce(d.finished_at > a.closes_at + interval '2 minutes', false),
            'wrong', case when d.id is not null and a.closes_at is not null and now() > a.closes_at then (
              select coalesce(jsonb_agg(q.n order by q.n), '[]'::jsonb) from (
                select tq.id, row_number() over (order by s.position, tq.position) as n from public.test_questions tq join public.test_sections s on s.id = tq.section_id where s.test_id = a.test_id
              ) q where not exists (select 1 from public.test_answers ans where ans.attempt_id = d.id and ans.question_id = q.id and ans.is_correct)) end)
          from public.test_assignments a
          left join lateral (select t.* from public.test_attempts t where t.assignment_id = a.id and t.student_id = ls.student_id and t.finished_at is not null order by t.score desc nulls last limit 1) d on true
          where a.test_id = ls.homework_test_id and a.group_id = ls.group_id and a.opens_at <= now())
      ) order by ls.lesson_date desc, ls.subject desc), '[]'::jsonb) from ls where ls.at <= now()),
    -- дата ближайшего занятия, материалы которого ещё закрыты (без темы)
    'next', (select min(ls.lesson_date) from ls where (ls.at is null or ls.at > now()) and ls.lesson_date >= (now() at time zone 'Asia/Almaty')::date)
  );
$$;

revoke execute on function public.save_group_plan(uuid, text, uuid, uuid, date, text) from public, anon;
revoke execute on function public.set_lesson_material(uuid, text, uuid) from public, anon;
revoke execute on function public.open_lesson_material(uuid, boolean) from public, anon;
revoke execute on function public.group_materials(uuid, date, date) from public, anon;
revoke execute on function public.my_materials() from public, anon;
grant execute on function public.save_group_plan(uuid, text, uuid, uuid, date, text) to authenticated;
grant execute on function public.set_lesson_material(uuid, text, uuid) to authenticated;
grant execute on function public.open_lesson_material(uuid, boolean) to authenticated;
grant execute on function public.group_materials(uuid, date, date) to authenticated;
grant execute on function public.my_materials() to authenticated;

-- 8) Домашки: сдать можно и после срока (пометка «поздно»); до открытия домашку не увидеть ---------------------------
create or replace function public.hw_start(p_assignment uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.current_user_student_id(); a record; v_id uuid; v_try integer;
begin
  if not public.hw_assignment_ok(p_assignment) then raise exception 'Домашка не найдена'; end if;
  select * into a from public.test_assignments where id = p_assignment;
  select id into v_id from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is null order by try_no desc limit 1;
  if v_id is not null then return v_id; end if;
  if now() < a.opens_at then raise exception 'Домашка ещё не открыта'; end if;
  if exists (select 1 from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is not null) then
    raise exception 'Домашка уже сдана — попытка одна';
  end if;
  select coalesce(max(try_no), 0) + 1 into v_try from public.test_attempts where test_id = a.test_id and student_id = v_student;
  if v_try > 99 then raise exception 'Слишком много попыток'; end if;
  insert into public.test_attempts (assignment_id, test_id, student_id, current_position, section_started_at, try_no)
  values (a.id, a.test_id, v_student, coalesce((select min(position) from public.test_sections where test_id = a.test_id), 1), now(), v_try)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.hw_view(p_assignment uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.current_user_student_id(); a record; t record; v_open record; v_best record; v_after boolean; v_keys boolean; v_tries integer;
begin
  if not public.hw_assignment_ok(p_assignment) then raise exception 'Домашка не найдена'; end if;
  select * into a from public.test_assignments where id = p_assignment;
  if now() < a.opens_at then raise exception 'Домашка ещё не открыта'; end if;
  select * into t from public.online_tests where id = a.test_id;
  v_after := a.closes_at is not null and now() > a.closes_at;
  select * into v_open from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is null order by try_no desc limit 1;
  select * into v_best from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is not null
    order by score desc nulls last, finished_at desc limit 1;
  select count(*) into v_tries from public.test_attempts where assignment_id = a.id and student_id = v_student and finished_at is not null;
  -- ответы — после срока и только тому, кто уже сдал (после срока сдать ещё можно)
  v_keys := v_after and v_best.id is not null and v_open.id is null;
  return jsonb_build_object(
    'title', t.title, 'description', t.description, 'opens_at', a.opens_at, 'closes_at', a.closes_at, 'pass_pct', a.pass_pct,
    'after_deadline', v_after, 'tries', v_tries,
    'attempt_id', v_open.id,
    'best', case when v_best.id is null then null else jsonb_build_object('score', v_best.score, 'max', v_best.max_score, 'finished_at', v_best.finished_at, 'late', coalesce(v_best.finished_at > a.closes_at + interval '2 minutes', false)) end,
    'questions', (select coalesce(jsonb_agg(x.j order by x.n), '[]'::jsonb) from (
      select row_number() over (order by s.position, q.position) as n, jsonb_build_object(
        'id', q.id, 'n', row_number() over (order by s.position, q.position), 'kind', q.kind, 'passage', q.passage, 'stem', q.stem,
        'image', q.image, 'options', q.options, 'section', s.section,
        'my', (select ans.answer from public.test_answers ans where ans.attempt_id = coalesce(v_open.id, v_best.id) and ans.question_id = q.id),
        'correct', case when v_keys then (select ans.is_correct from public.test_answers ans where ans.attempt_id = v_best.id and ans.question_id = q.id) end,
        'key', case when v_keys then q.answer end
      ) as j
      from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.id) x)
  );
end;
$$;

create or replace function public.hw_save(p_attempt uuid, p_question uuid, p_answer text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  select * into t from public.test_attempts where id = p_attempt;
  if t.finished_at is not null then return false; end if;
  if not exists (select 1 from public.online_tests o where o.id = t.test_id and o.kind = 'homework') then raise exception 'Это не домашка'; end if;
  if not exists (select 1 from public.test_questions q join public.test_sections s on s.id = q.section_id where q.id = p_question and s.test_id = t.test_id) then
    raise exception 'Вопрос не из этой домашки';
  end if;
  insert into public.test_answers (attempt_id, question_id, answer, updated_at)
  values (p_attempt, p_question, left(coalesce(p_answer, ''), 50), now())
  on conflict (attempt_id, question_id) do update set answer = excluded.answer, updated_at = now();
  return true;
end;
$$;

create or replace function public.hw_submit(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if not public.own_attempt(p_attempt) then raise exception 'Нет доступа'; end if;
  select * into t from public.test_attempts where id = p_attempt;
  if not exists (select 1 from public.online_tests o where o.id = t.test_id and o.kind = 'homework') then raise exception 'Это не домашка'; end if;
  if t.finished_at is null then
    perform public.score_attempt(p_attempt);
    update public.test_attempts set finished_at = now() where id = p_attempt;
  end if;
  select * into t from public.test_attempts where id = p_attempt;
  return jsonb_build_object('score', t.score, 'max', t.max_score);
end;
$$;

drop function if exists public.my_homework();
create or replace function public.my_homework()
returns table (
  assignment_id uuid, title text, opens_at timestamptz, closes_at timestamptz, pass_pct smallint, questions integer, section text,
  tries integer, best_score numeric, max_score numeric, in_progress boolean, late boolean
)
language sql stable security definer set search_path = public as $$
  select a.id, t.title, a.opens_at, a.closes_at, a.pass_pct,
    (select count(*) from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.id)::integer,
    (select s.section from public.test_sections s where s.test_id = t.id order by s.position limit 1),
    (select count(*) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null)::integer,
    (select max(x.score) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null),
    (select max(x.max_score) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null),
    exists (select 1 from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is null),
    coalesce((select min(x.finished_at) from public.test_attempts x where x.assignment_id = a.id and x.student_id = e.student_id and x.finished_at is not null) > a.closes_at + interval '2 minutes', false)
  from public.test_assignments a
  join public.online_tests t on t.id = a.test_id and t.kind = 'homework'
  join public.enrollments e on e.group_id = a.group_id and e.ends_on is null and e.student_id = public.current_user_student_id()
  where a.opens_at <= now() and (a.closes_at is null or a.closes_at > now() - interval '30 days')
  order by a.closes_at desc nulls last;
$$;
revoke execute on function public.my_homework() from public, anon;
grant execute on function public.my_homework() to authenticated;

drop function if exists public.hw_results(uuid);
create function public.hw_results(p_test uuid)
returns table (
  assignment_id uuid, group_id uuid, group_name text, closes_at timestamptz, pass_pct smallint,
  student_id uuid, full_name text, tries integer, best_score numeric, max_score numeric, last_at timestamptz, in_progress boolean, status text,
  active_sec integer, wall_sec integer, late boolean
)
language sql stable security definer set search_path = public as $$
  select a.id, g.id, g.name, a.closes_at, a.pass_pct, s.id, trim(s.last_name || ' ' || s.first_name),
    coalesce(b.tries, 0), b.best, b.mx, b.last_at, coalesce(b.open, false),
    case
      when b.best is not null and b.mx > 0 and 100.0 * b.best / b.mx >= coalesce(a.pass_pct, 0) then 'done'
      when b.best is not null then 'partial'
      when a.closes_at is not null and now() > a.closes_at then 'none'
      else 'waiting'
    end,
    b.active_sec, b.wall_sec, coalesce(b.last_at > a.closes_at + interval '2 minutes', false)
  from public.test_assignments a
  join public.online_tests t on t.id = a.test_id and t.kind = 'homework'
  join public.groups g on g.id = a.group_id
  join public.enrollments e on e.group_id = a.group_id and e.ends_on is null and e.course_id = 'sat'
  join public.students s on s.id = e.student_id
  left join lateral (
    select count(*) filter (where x.finished_at is not null)::integer as tries,
           max(x.score) filter (where x.finished_at is not null) as best,
           max(x.max_score) filter (where x.finished_at is not null) as mx,
           max(x.finished_at) as last_at,
           bool_or(x.finished_at is null) as open,
           (max(x.active_sec) filter (where x.finished_at is not null))::integer as active_sec,
           (max(extract(epoch from x.finished_at - x.started_at)) filter (where x.finished_at is not null))::integer as wall_sec
    from public.test_attempts x where x.assignment_id = a.id and x.student_id = s.id
  ) b on true
  where a.test_id = p_test and public.is_sat_team()
  order by g.name, s.last_name, s.first_name;
$$;
revoke execute on function public.hw_results(uuid) from public, anon;
grant execute on function public.hw_results(uuid) to authenticated;

notify pgrst, 'reload schema';
