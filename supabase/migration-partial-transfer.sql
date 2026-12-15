-- TODAY Scholars — Partial mock с сайта → «Результаты → Partial Mock Tests».
-- transfer_test_to_mock: теперь переносит и Partial mock (мок с kind = 'partial'); у частичного мока
-- раздела, которого нет в тесте, в баллах нет (null). Одобряют учителя тех разделов, что есть в тесте.
-- Файл можно запускать повторно. Откат — rollback-partial-transfer.sql.

create or replace function public.transfer_test_to_mock(p_assignment uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare a record; v_title text; v_kind text; v_stream uuid; v_mock uuid; n integer;
begin
  select * into a from public.test_assignments where id = p_assignment;
  if a is null then raise exception 'Публикация не найдена'; end if;
  if not (public.is_head() or public.can_manage_sat() or public.can_edit_group(a.group_id)) then
    raise exception 'Нет прав на эту группу' using errcode = '42501';
  end if;
  select title, kind into v_title, v_kind from public.online_tests where id = a.test_id;
  if v_kind not in ('full_mock', 'partial_mock') then raise exception 'В моки переносится только Full или Partial mock'; end if;
  if a.mock_id is not null then raise exception 'Баллы этой группы уже перенесены'; end if;
  if exists (
    select distinct s.section from public.test_sections s where s.test_id = a.test_id
    except select section from public.test_approvals where assignment_id = p_assignment
  ) then
    raise exception 'Сначала учителя разделов теста одобряют результаты';
  end if;
  select stream_id into v_stream from public.groups where id = a.group_id;
  insert into public.mocks (stream_id, title, mock_date, created_by, kind)
  values (v_stream, v_title || ' (онлайн)', (now() at time zone 'Asia/Almaty')::date, auth.uid(),
          case when v_kind = 'partial_mock' then 'partial' else 'full' end)
  returning id into v_mock;

  insert into public.mock_results (mock_id, student_id, verbal, math, entered_by)
  select v_mock, t.student_id,
    case when x.v_max > 0 then (round((200 + 600 * least(1, greatest(0, x.v_got / x.v_max))) / 10) * 10)::integer end,
    case when x.m_max > 0 then (round((200 + 600 * least(1, greatest(0, x.m_got / x.m_max))) / 10) * 10)::integer end,
    auth.uid()
  from public.test_attempts t
  cross join lateral (
    select
      sum(case when s.section = 'verbal' then coalesce(an.points_awarded, 0) else 0 end) as v_got,
      sum(case when s.section = 'verbal' then q.points else 0 end) as v_max,
      sum(case when s.section = 'math' then coalesce(an.points_awarded, 0) else 0 end) as m_got,
      sum(case when s.section = 'math' then q.points else 0 end) as m_max
    from public.test_questions q
    join public.test_sections s on s.id = q.section_id and s.test_id = t.test_id
    left join public.test_answers an on an.attempt_id = t.id and an.question_id = q.id
  ) x
  where t.assignment_id = p_assignment and t.try_no = 1 and t.finished_at is not null
    and (case when v_kind = 'partial_mock' then x.v_max > 0 or x.m_max > 0 else x.v_max > 0 and x.m_max > 0 end);
  get diagnostics n = row_count;

  update public.test_assignments set mock_id = v_mock where id = p_assignment;
  return n;
end;
$$;
revoke execute on function public.transfer_test_to_mock(uuid) from public, anon;
grant execute on function public.transfer_test_to_mock(uuid) to authenticated;

notify pgrst, 'reload schema';
