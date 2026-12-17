-- Откат migration-mock-auto.sql: без автопереноса; перенос снова по кнопке после одобрений
-- (функция transfer_test_to_mock — как в migration-partial-transfer.sql, его нужно запустить после этого файла).
-- Уже перенесённые моки и баллы остаются.

drop trigger if exists test_attempts_sync_mock on public.test_attempts;
drop function if exists public.trg_attempt_sync_mock();
drop function if exists public.sync_mock(uuid);

notify pgrst, 'reload schema';
