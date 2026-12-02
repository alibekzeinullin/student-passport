-- Откат SAT этапа 12: команда SAT снова не видит контакты учеников.
drop function if exists public.sat_students_basic(uuid[]);
notify pgrst, 'reload schema';
