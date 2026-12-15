-- Откат migration-words-zero.sql: снова 1–3. Отметки 0 перед этим убираются (становятся пустыми).

update public.lesson_marks set words = null where words = 0;
alter table public.lesson_marks drop constraint if exists lesson_marks_words_check;
alter table public.lesson_marks add constraint lesson_marks_words_check check (words between 1 and 3);

notify pgrst, 'reload schema';
