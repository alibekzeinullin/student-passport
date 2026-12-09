-- Откат отчётов после встреч.
drop table if exists public.meeting_reports;
notify pgrst, 'reload schema';
