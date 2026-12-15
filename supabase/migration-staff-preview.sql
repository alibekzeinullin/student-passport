-- TODAY Scholars — предпросмотр только для руководителя:
--   1) «Посмотреть как ученик» — только руководитель (раньше и учителя/кураторы своих групп);
--   2) «Посмотреть как сотрудник» — руководитель видит сайт глазами учителя/куратора, только чтение.
-- Как работает (2): сайт шлёт заголовок x-preview-user. Перед каждым запросом PostgREST вызывает preview_pre_request():
-- если запрос GET (транзакция «только чтение»), вызывающий — руководитель, а цель — сотрудник, в claims подставляется
-- его id, и auth.uid() на этот запрос = сотрудник. Любая ошибка внутри — запрос идёт как обычно.
-- Файл можно запускать повторно. Откат — rollback-staff-preview.sql.

create or replace function public.can_preview_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'student') <> 'student' and public.is_head();
$$;

create or replace function public.preview_pre_request()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_target text;
  v_claims jsonb;
begin
  begin
    v_target := nullif(current_setting('request.headers', true), '')::json ->> 'x-preview-user';
    if v_target is null or v_target !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
    if coalesce(current_setting('request.method', true), '') <> 'GET' then return; end if;
    if not public.is_head() then return; end if;
    if not exists (select 1 from public.profiles where id = v_target::uuid and role <> 'student') then return; end if;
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

alter role authenticator set pgrst.db_pre_request = 'public.preview_pre_request';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
