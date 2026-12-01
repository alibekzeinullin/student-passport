-- Откат SAT этапа 11: мокам без даты ставится дата создания; комментарий удаляется.
update public.mocks set mock_date = created_at::date where mock_date is null;
alter table public.mocks alter column mock_date set not null;
alter table public.mocks drop column if exists note;
alter table public.practices drop column if exists section;
-- функции my_mock_rank (sat-4), mock_rank_history (sat-9), sat_attention (sat-6) — перезапустите эти файлы
notify pgrst, 'reload schema';
