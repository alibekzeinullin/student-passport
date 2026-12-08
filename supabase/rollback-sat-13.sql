-- Откат SAT этапа 13: без «ДЗ нет», практис снова одним результатом, без заявок на доп. занятие.
-- Внимание: заявки на доп. занятия и результаты секций практисов удаляются.

drop function if exists public.sat_extra_list();
drop table if exists public.sat_extra_requests;
drop function if exists public.sat_extra_stamp();
drop function if exists public.can_run_extra();

delete from public.practices where test_section_id is not null;
drop index if exists public.practices_assignment_section_idx;
alter table public.practices drop column if exists test_section_id;
create unique index if not exists practices_assignment_idx on public.practices (assignment_id) where assignment_id is not null;

create or replace function public.sync_practice(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; a record; v_kind text; v_title text; v_practice uuid; v_topic uuid; v_total integer; v_right integer;
begin
  select * into t from public.test_attempts where id = p_attempt;
  if t is null or t.finished_at is null then return; end if;
  select kind, title into v_kind, v_title from public.online_tests where id = t.test_id;
  if v_kind <> 'practice' then return; end if;
  select * into a from public.test_assignments where id = t.assignment_id;
  select count(*) into v_total from public.test_questions q join public.test_sections s on s.id = q.section_id where s.test_id = t.test_id;
  if v_total = 0 then return; end if;
  select q.topic_id into v_topic from public.test_questions q join public.test_sections s on s.id = q.section_id
  where s.test_id = t.test_id and q.topic_id is not null group by q.topic_id order by count(*) desc limit 1;

  select id into v_practice from public.practices where assignment_id = a.id;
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
end;
$$;
revoke execute on function public.sync_practice(uuid) from public, anon, authenticated;

alter table public.lessons drop column if exists no_homework;

notify pgrst, 'reload schema';
