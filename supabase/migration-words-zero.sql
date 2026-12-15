-- TODAY Scholars — «Слова» (жизни): можно поставить 0 — все сердца сгорели (было 1–3).
-- Файл можно запускать повторно. Откат — rollback-words-zero.sql.

alter table public.lesson_marks drop constraint if exists lesson_marks_words_check;
alter table public.lesson_marks add constraint lesson_marks_words_check check (words between 0 and 3);

notify pgrst, 'reload schema';
