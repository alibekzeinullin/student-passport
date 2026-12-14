-- Откат migration-sat-feedback.sql
drop function if exists public.my_sat_teachers();
drop function if exists public.sat_feedback_save(uuid, text, text[], text[]);
drop function if exists public.can_write_sat_feedback(uuid, text);
drop table if exists public.sat_feedback;
notify pgrst, 'reload schema';
