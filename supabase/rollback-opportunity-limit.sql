-- Откат лимита возможностей.
drop trigger if exists student_deadlines_opportunity_limit on public.student_deadlines;
drop function if exists public.enforce_opportunity_limit();
alter table public.students drop constraint if exists students_opportunity_limit_check;
alter table public.students drop column if exists opportunity_limit;
notify pgrst, 'reload schema';
