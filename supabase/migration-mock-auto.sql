-- TODAY Scholars — Full и Partial mock с сайта сразу попадают в «Результаты», без одобрений учителей.
-- sync_mock(attempt): для первой попытки Full/Partial mock создаёт мок группы (один на публикацию, «<тест> (онлайн)»)
-- и записывает баллы ученика по шкале 200–800 (по доле баллов раздела). Раздела, которого нет в тесте, в баллах нет.
-- Вызывается триггером, когда попытку оценили (score), — в т.ч. при пересчёте после правки ключа.
-- transfer_test_to_mock больше не требует одобрений: пересобирает баллы всей группы (кнопка «Обновить в результатах»).
-- В конце — разовый перенос уже сданных моков. Файл можно запускать повторно. Откат — rollback-mock-auto.sql.

create or replace function public.sync_mock(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; a record; v_kind text; v_title text; v_stream uuid; v_mock uuid;
  v_got numeric; v_max numeric; m_got numeric; m_max numeric;
begin
  select * into t from public.test_attempts where id = p_attempt;
  if t is null or t.finished_at is null or t.try_no <> 1 then return; end if;
  select kind, title into v_kind, v_title from public.online_tests where id = t.test_id;
  if v_kind not in ('full_mock', 'partial_mock') then return; end if;
  select * into a from public.test_assignments where id = t.assignment_id for update;
  if a is null then return; end if;

  v_mock := a.mock_id;
  if v_mock is null or not exists (select 1 from public.mocks where id = v_mock) then
    select stream_id into v_stream from public.groups where id = a.group_id;
    insert into public.mocks (stream_id, title, mock_date, kind)
    values (v_stream, v_title || ' (онлайн)', (coalesce(t.finished_at, now()) at time zone 'Asia/Almaty')::date,
            case when v_kind = 'partial_mock' then 'partial' else 'full' end)
    returning id into v_mock;
    update public.test_assignments set mock_id = v_mock where id = a.id;
  end if;

  select
    sum(case when s.section = 'verbal' then coalesce(an.points_awarded, 0) else 0 end),
    sum(case when s.section = 'verbal' then q.points else 0 end),
    sum(case when s.section = 'math' then coalesce(an.points_awarded, 0) else 0 end),
    sum(case when s.section = 'math' then q.points else 0 end)
  into v_got, v_max, m_got, m_max
  from public.test_questions q
  join public.test_sections s on s.id = q.section_id and s.test_id = t.test_id
  left join public.test_answers an on an.attempt_id = t.id and an.question_id = q.id;

  if coalesce(v_max, 0) = 0 and coalesce(m_max, 0) = 0 then return; end if;

  insert into public.mock_results (mock_id, student_id, verbal, math)
  values (
    v_mock, t.student_id,
    case when v_max > 0 then (round((200 + 600 * least(1, greatest(0, v_got / v_max))) / 10) * 10)::integer end,
    case when m_max > 0 then (round((200 + 600 * least(1, greatest(0, m_got / m_max))) / 10) * 10)::integer end
  )
  on conflict (mock_id, student_id) do update
    set verbal = excluded.verbal, math = excluded.math, updated_at = now();
end;
$$;
revoke execute on function public.sync_mock(uuid) from public, anon, authenticated;

create or replace function public.trg_attempt_sync_mock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.finished_at is not null and new.try_no = 1 then
    begin
      perform public.sync_mock(new.id);
    exception when others then
      -- перенос в результаты не должен мешать ученику сдать тест
      raise warning 'sync_mock %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;
drop trigger if exists test_attempts_sync_mock on public.test_attempts;
create trigger test_attempts_sync_mock
  after insert or update of score, finished_at on public.test_attempts
  for each row execute function public.trg_attempt_sync_mock();

create or replace function public.transfer_test_to_mock(p_assignment uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare a record; v_kind text; n integer := 0; r record;
begin
  select * into a from public.test_assignments where id = p_assignment;
  if a is null then raise exception 'Публикация не найдена'; end if;
  if not (public.is_head() or public.can_manage_sat() or public.can_edit_group(a.group_id)) then
    raise exception 'Нет прав на эту группу' using errcode = '42501';
  end if;
  select kind into v_kind from public.online_tests where id = a.test_id;
  if v_kind not in ('full_mock', 'partial_mock') then raise exception 'В результаты переносится только Full или Partial mock'; end if;
  for r in select id from public.test_attempts where assignment_id = p_assignment and try_no = 1 and finished_at is not null loop
    perform public.sync_mock(r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.transfer_test_to_mock(uuid) from public, anon;
grant execute on function public.transfer_test_to_mock(uuid) to authenticated;

-- разово: уже сданные Full/Partial mock — в результаты
do $$
declare r record;
begin
  for r in
    select t.id from public.test_attempts t join public.online_tests o on o.id = t.test_id
    where o.kind in ('full_mock', 'partial_mock') and t.try_no = 1 and t.finished_at is not null
  loop
    perform public.sync_mock(r.id);
  end loop;
end $$;

notify pgrst, 'reload schema';
