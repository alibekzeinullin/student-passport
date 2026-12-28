-- TODAY Scholars — личные заметки ментора об учениках: встречи с родителями, просьбы, замечания, советы.
-- Видит, меняет и удаляет только автор: ни ученик, ни родитель, ни другие менторы, ни руководитель их не получают.
-- В историю действий не пишутся. Файл можно запускать повторно. Откат — rollback-private-notes.sql.

create table if not exists public.private_notes (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- пусто — общая заметка, не про конкретного ученика
  student_id uuid references public.students (id) on delete cascade,
  kind text not null default 'parents' check (kind in ('parents', 'request', 'remark', 'advice')),
  note_date date not null default ((now() at time zone 'Asia/Almaty')::date),
  body text not null check (length(btrim(body)) > 0 and length(body) <= 10000),
  -- для просьб: выполнено
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists private_notes_author_idx on public.private_notes (author_id, student_id, note_date desc);

drop trigger if exists private_notes_set_updated_at on public.private_notes;
create trigger private_notes_set_updated_at before update on public.private_notes for each row execute function public.set_updated_at();

alter table public.private_notes enable row level security;
drop policy if exists private_notes_own on public.private_notes;
create policy private_notes_own on public.private_notes for all to authenticated
  using (author_id = auth.uid() and public.is_admin())
  with check (author_id = auth.uid() and public.is_admin());
revoke all on public.private_notes from anon;
grant select, insert, update, delete on public.private_notes to authenticated;

notify pgrst, 'reload schema';
