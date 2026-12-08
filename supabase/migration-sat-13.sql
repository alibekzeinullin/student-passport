-- TODAY Scholars — SAT, этап 13
-- 1) «Сегодня без ДЗ» на занятии (lessons.no_homework)
-- 2) Практис из нескольких секций (модулей): у каждой секции свой результат в «Практисах»
--    (например, Verbal: секция 1 — накопительная, секция 2 — текущая тема)
-- 3) Доп. занятия теперь — заявки куратору: учитель выбирает учеников и пишет проблемную тему,
--    куратор назначает время, проводит и отмечает «проведено»; учителя видят статус
-- Файл можно запускать повторно. Откат — rollback-sat-13.sql.

-- 1) Без домашки ---------------------------------------------------------------------------------
alter table public.lessons add column if not exists no_homework boolean not null default false;

-- 2) Практис по секциям ----------------------------------------------------------------------------
alter table public.practices add column if not exists test_section_id uuid references public.test_sections (id) on delete cascade;
drop index if exists public.practices_assignment_idx;
create unique index if not exists practices_assignment_section_idx
  on public.practices (assignment_id, coalesce(test_section_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where assignment_id is not null;

create or replace function public.sync_practice(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record; a record; s record;
  v_kind text; v_title text; v_mods integer; v_practice uuid; v_topic uuid; v_top integer; v_total integer; v_right integer; v_name text;
begin
  select * into t from public.test_attempts where id = p_attempt;
  if t is null or t.finished_at is null then return; end if;
  select kind, title into v_kind, v_title from public.online_tests where id = t.test_id;
  if v_kind <> 'practice' then return; end if;
  select * into a from public.test_assignments where id = t.assignment_id;
  select count(*) into v_mods from public.test_sections ts
  where ts.test_id = t.test_id and exists (select 1 from public.test_questions q where q.section_id = ts.id);
  if v_mods = 0 then return; end if;

  if v_mods = 1 then
    -- Одна секция — как раньше: один результат на весь практис
    select count(*) into v_total from public.test_questions q join public.test_sections ts on ts.id = q.section_id where ts.test_id = t.test_id;
    select q.topic_id into v_topic from public.test_questions q join public.test_sections ts on ts.id = q.section_id
    where ts.test_id = t.test_id and q.topic_id is not null group by q.topic_id order by count(*) desc limit 1;

    select id into v_practice from public.practices where assignment_id = a.id and test_section_id is null;
    if v_practice is null then
      insert into public.practices (group_id, practice_date, topic_id, title, max_score, created_by, assignment_id)
      values (a.group_id, (a.opens_at at time zone 'Asia/Almaty')::date, v_topic, v_title, least(v_total, 200), a.published_by, a.id)
      returning id into v_practice;
    else
      update public.practices set topic_id = v_topic, title = v_title, max_score = least(v_total, 200) where id = v_practice;
    end if;

    select count(*) filter (where is_correct) into v_right from public.test_answers where attempt_id = p_attempt;
    insert into public.practice_results (practice_id, student_id, attempt, correct)
    values (v_practice, t.student_id, t.try_no, least(v_right, least(v_total, 200)))
    on conflict (practice_id, student_id, attempt) do update set correct = excluded.correct;
    return;
  end if;

  -- Несколько секций — отдельный результат у каждой
  for s in
    select ts.* from public.test_sections ts
    where ts.test_id = t.test_id and exists (select 1 from public.test_questions q where q.section_id = ts.id)
    order by ts.position
  loop
    select count(*) into v_total from public.test_questions q where q.section_id = s.id;
    -- Тема секции — только если ей посвящена хотя бы половина вопросов (накопительная секция остаётся без темы)
    select q.topic_id, count(*) into v_topic, v_top from public.test_questions q
    where q.section_id = s.id and q.topic_id is not null group by q.topic_id order by count(*) desc limit 1;
    if v_topic is not null and v_top * 2 < v_total then v_topic := null; end if;
    v_name := v_title || ' · ' || coalesce(nullif(trim(s.title), ''), 'Секция ' || s.position);

    select id into v_practice from public.practices where assignment_id = a.id and test_section_id = s.id;
    if v_practice is null then
      insert into public.practices (group_id, practice_date, topic_id, title, max_score, created_by, assignment_id, test_section_id, section)
      values (a.group_id, (a.opens_at at time zone 'Asia/Almaty')::date, v_topic, v_name, least(v_total, 200), a.published_by, a.id, s.id, s.section)
      returning id into v_practice;
    else
      update public.practices set topic_id = v_topic, title = v_name, max_score = least(v_total, 200), section = s.section where id = v_practice;
    end if;

    select count(*) filter (where ans.is_correct) into v_right
    from public.test_answers ans join public.test_questions q on q.id = ans.question_id
    where ans.attempt_id = p_attempt and q.section_id = s.id;
    insert into public.practice_results (practice_id, student_id, attempt, correct)
    values (v_practice, t.student_id, t.try_no, least(v_right, least(v_total, 200)))
    on conflict (practice_id, student_id, attempt) do update set correct = excluded.correct;
  end loop;
end;
$$;
revoke execute on function public.sync_practice(uuid) from public, anon, authenticated;

-- 3) Заявки на доп. занятие ------------------------------------------------------------------------
create table if not exists public.sat_extra_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  student_ids uuid[] not null check (cardinality(student_ids) > 0),
  comment text not null check (length(trim(comment)) > 0),
  status text not null default 'new' check (status in ('new', 'scheduled', 'done')),
  scheduled_at timestamptz,
  done_at timestamptz,
  done_by uuid,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists sat_extra_requests_group_idx on public.sat_extra_requests (group_id, created_at desc);
alter table public.sat_extra_requests enable row level security;

-- Кто проводит доп. занятия: куратор SAT и руководитель
create or replace function public.can_run_extra()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_admin() or public.is_head() or public.has_staff_role('sat_curator'); $$;
revoke execute on function public.can_run_extra() from public, anon;
grant execute on function public.can_run_extra() to authenticated;

drop policy if exists "sat_extra_select" on public.sat_extra_requests;
create policy "sat_extra_select" on public.sat_extra_requests for select to authenticated using (public.is_sat_team());
drop policy if exists "sat_extra_insert" on public.sat_extra_requests;
create policy "sat_extra_insert" on public.sat_extra_requests for insert to authenticated
  with check (created_by = auth.uid() and status = 'new' and (public.can_edit_group(group_id) or public.can_run_extra()));
drop policy if exists "sat_extra_update" on public.sat_extra_requests;
create policy "sat_extra_update" on public.sat_extra_requests for update to authenticated
  using (public.can_run_extra()) with check (public.can_run_extra());
-- Удалить: автор — пока занятие не проведено; куратор и руководитель — всегда
drop policy if exists "sat_extra_delete" on public.sat_extra_requests;
create policy "sat_extra_delete" on public.sat_extra_requests for delete to authenticated
  using (public.can_run_extra() or (created_by = auth.uid() and status <> 'done'));
grant select, insert, update, delete on public.sat_extra_requests to authenticated;

-- «Проведено» ставит текущий пользователь и время
create or replace function public.sat_extra_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and (old.status is distinct from 'done') then
    new.done_at := now();
    new.done_by := auth.uid();
  elsif new.status <> 'done' then
    new.done_at := null;
    new.done_by := null;
  end if;
  return new;
end;
$$;
drop trigger if exists sat_extra_stamp on public.sat_extra_requests;
create trigger sat_extra_stamp before update on public.sat_extra_requests for each row execute function public.sat_extra_stamp();

-- Список заявок с именами (учителя не читают students напрямую)
create or replace function public.sat_extra_list()
returns table (
  id uuid, group_id uuid, group_name text, student_ids uuid[], student_names text[], comment text, status text,
  scheduled_at timestamptz, done_at timestamptz, done_by_name text, created_by uuid, created_by_name text, created_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select r.id, r.group_id, g.name, r.student_ids,
    array(select coalesce(nullif(trim(st.last_name || ' ' || st.first_name), ''), 'ученик') from unnest(r.student_ids) with ordinality u(sid, n)
          left join public.students st on st.id = u.sid order by u.n),
    r.comment, r.status, r.scheduled_at, r.done_at,
    coalesce((select m.full_name from public.staff_members m where m.user_id = r.done_by), ''),
    r.created_by,
    coalesce((select m.full_name from public.staff_members m where m.user_id = r.created_by), ''),
    r.created_at
  from public.sat_extra_requests r
  join public.groups g on g.id = r.group_id
  where public.is_sat_team()
    and (r.status <> 'done' or r.done_at > now() - interval '60 days')
  order by r.created_at desc;
$$;
revoke execute on function public.sat_extra_list() from public, anon;
grant execute on function public.sat_extra_list() to authenticated;

-- Живое обновление
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sat_extra_requests') then
    alter publication supabase_realtime add table public.sat_extra_requests;
  end if;
end $$;

notify pgrst, 'reload schema';
