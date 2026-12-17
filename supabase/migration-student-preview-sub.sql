-- TODAY Scholars — предпросмотр кабинета ученика: база отвечает строго как этому ученику.
-- Раньше в предпросмотре чтение шло с правами руководителя, и там, где страница полагается на права ученика
-- (расписание, тесты), руководитель видел занятия всех групп. Теперь preview_pre_request для GET-запроса
-- с заголовком x-preview-student (и руководителем у руля) подменяет sub на аккаунт этого ученика —
-- так же, как для предпросмотра сотрудника (x-preview-user). Запись по-прежнему невозможна: GET = только чтение.
-- Файл можно запускать повторно. Откат — rollback-student-preview-sub.sql (функция как в migration-staff-preview).

create or replace function public.preview_pre_request()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_headers json;
  v_target text;
  v_student text;
  v_claims jsonb;
begin
  begin
    if coalesce(current_setting('request.method', true), '') <> 'GET' then return; end if;
    v_headers := nullif(current_setting('request.headers', true), '')::json;
    if v_headers is null then return; end if;
    v_target := v_headers ->> 'x-preview-user';
    v_student := v_headers ->> 'x-preview-student';
    if v_target is null and v_student is null then return; end if;
    if not public.is_head() then return; end if;

    if v_target is not null then
      -- сайт глазами сотрудника
      if v_target !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
      if not exists (select 1 from public.profiles where id = v_target::uuid and role <> 'student') then return; end if;
    else
      -- кабинет глазами ученика: его аккаунт (если аккаунта нет — остаётся прежнее поведение)
      if v_student !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
      select p.id::text into v_target from public.profiles p
      where p.student_id = v_student::uuid and p.role = 'student' limit 1;
      if v_target is null then return; end if;
    end if;

    v_claims := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
      || jsonb_build_object('sub', v_target, 'preview_by', auth.uid()::text);
    perform set_config('request.jwt.claims', v_claims::text, true);
    perform set_config('request.jwt.claim.sub', v_target, true);
  exception when others then
    return;
  end;
end;
$$;
grant execute on function public.preview_pre_request() to anon, authenticated;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
