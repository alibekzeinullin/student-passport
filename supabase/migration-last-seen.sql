-- TODAY Scholars — «был(а) на сайте» вместо «последний вход»
-- last_sign_in_at меняется только при вводе пароля; пока человек не выходит из аккаунта, сайт продлевает сессию
-- (auth.sessions.refreshed_at / updated_at — примерно раз в час активности). Берём самое позднее из этого.
-- Только для сервера (service_role): страницы «Команда» и «Входы учеников». Данные не меняются.
-- Файл можно запускать повторно. Откат — rollback-last-seen.sql.

create or replace function public.users_last_seen()
returns table (user_id uuid, last_seen timestamptz)
language sql stable security definer set search_path = public, auth
as $$
  select u.id,
    nullif(greatest(
      coalesce(u.last_sign_in_at, '-infinity'::timestamptz),
      coalesce(max(s.refreshed_at) at time zone 'UTC', '-infinity'::timestamptz),
      coalesce(max(s.updated_at), '-infinity'::timestamptz)
    ), '-infinity'::timestamptz)
  from auth.users u
  left join auth.sessions s on s.user_id = u.id
  group by u.id, u.last_sign_in_at;
$$;
revoke execute on function public.users_last_seen() from public, anon, authenticated;
grant execute on function public.users_last_seen() to service_role;

notify pgrst, 'reload schema';
