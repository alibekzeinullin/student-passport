-- Откат: страницы снова показывают «последний вход» (last_sign_in_at)
drop function if exists public.users_last_seen();
notify pgrst, 'reload schema';
