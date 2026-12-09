-- TODAY Scholars — короткий отчёт после индивидуальной встречи
-- Выполните в Supabase: SQL Editor → New query → вставьте весь файл → Run. Файл можно запускать повторно.
-- Откат: rollback-meeting-reports.sql
--
-- После сохранения индивидуальной встречи сервер пишет черновик (ИИ или шаблон) и присылает его
-- ментору в личный чат с ботом. Ментор жмёт «Отправить» — текст уходит в группу ученика.
-- Таблицу читает только ментор; создаёт и меняет её сервер (service role).

create table if not exists public.meeting_reports (
  meeting_id uuid primary key references public.meetings (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  draft text not null default '',
  source text not null default 'template',
  status text not null default 'draft',
  mentor_chat_id bigint,
  mentor_message_id bigint,
  awaiting_edit boolean not null default false,
  sent_at timestamptz,
  sent_text text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.meeting_reports drop constraint if exists meeting_reports_source_check;
alter table public.meeting_reports add constraint meeting_reports_source_check check (source in ('ai', 'template', 'mentor'));
alter table public.meeting_reports drop constraint if exists meeting_reports_status_check;
alter table public.meeting_reports add constraint meeting_reports_status_check check (status in ('draft', 'sent', 'skipped'));

create index if not exists meeting_reports_student_idx on public.meeting_reports (student_id);
create index if not exists meeting_reports_chat_idx on public.meeting_reports (mentor_chat_id) where awaiting_edit;

drop trigger if exists meeting_reports_set_updated_at on public.meeting_reports;
create trigger meeting_reports_set_updated_at
before update on public.meeting_reports
for each row execute function public.set_updated_at();

alter table public.meeting_reports enable row level security;

drop policy if exists "meeting_reports_admin_read" on public.meeting_reports;
create policy "meeting_reports_admin_read" on public.meeting_reports for select to authenticated
using (public.is_admin());

grant select on public.meeting_reports to authenticated;

notify pgrst, 'reload schema';
