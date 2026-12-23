"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Field";
import { todayLocal } from "@/lib/api-client";
import {
  addDays,
  assignHomework,
  cleanUrl,
  daysBetween,
  fmtDue,
  fmtSize,
  gradeOf,
  gradeTask,
  HW_MARK_LABELS,
  HW_SECTION_HREF,
  HW_STATUS_LABELS,
  hwFileUrl,
  isClosed,
  isOverdue,
  loadStudentTasks,
  meetingHwScore,
  notifyHomeworkChanged,
  onHomeworkChanged,
  removeHwFile,
  removeItem,
  setMentorComment,
  updateSubmission,
  uploadHwFile,
  type HwGrade,
  type HwStatus,
  type HwTask,
} from "@/lib/homework";


const STATUS_STYLE: Record<HwStatus, string> = {
  todo: "border-white/15 text-muted",
  in_progress: "border-sky-400/40 bg-sky-400/10 text-sky-300",
  partial: "border-gold/50 bg-gold/10 text-gold",
  done: "border-emerald-400/50 bg-emerald-400/10 text-emerald-300",
};

const COLLAPSED_KEY = "sp-homework-collapsed";
const HOMEWORK_HASH = "#sec-homework";

/** Свёрнута ли «Домашка»: запоминается в этом браузере; по ссылке на домашку открывается всегда. */
function useCollapsed(): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === "undefined" || window.location.hash === HOMEWORK_HASH) return false;
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    // пункт «Просрочена домашка…» из «Что нужно сделать» ведёт сюда же — раскрываем
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (link?.hash === HOMEWORK_HASH) setCollapsed(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  const change = (v: boolean) => {
    setCollapsed(v);
    try {
      localStorage.setItem(COLLAPSED_KEY, v ? "1" : "0");
    } catch {
      /* без запоминания */
    }
  };
  return [collapsed, change];
}

/**
 * «Домашка» ученика. Ученик отмечает, что сделал, и сдаёт ссылку / файл / ответ;
 * ментор видит сдачу, пишет комментарий и может дать задание только этому ученику.
 * Ментор оценивает прямо здесь (✗ или 1–5) или в форме встречи; задания сгруппированы по сроку,
 * у каждой группы — итог «домашки дня».
 */
export function HomeworkBlock({
  studentId,
  mode,
  standalone = false,
}: {
  studentId: string;
  mode: "student" | "admin";
  /** На странице «Домашка» у ментора: блок открыт всегда, кнопок «Скрыть» и «Вся домашка» нет */
  standalone?: boolean;
}) {
  const [tasks, setTasks] = useState<HwTask[] | null>(null);
  const [error, setError] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);
  const [savedCollapsed, setCollapsed] = useCollapsed();
  const collapsed = savedCollapsed && !standalone;
  const today = todayLocal();
  const fetchTasks = useCallback(
    () =>
      loadStudentTasks(studentId).then(
        (list) => ({ list, error: "" }),
        (err) => {
          console.error(err);
          return { list: null, error: "Не удалось загрузить домашку. Обновите страницу." };
        },
      ),
    [studentId],
  );
  const apply = (r: { list: HwTask[] | null; error: string }) => {
    if (r.list) setTasks(r.list);
    setError(r.error);
  };
  // после изменения — обновить и «Что не сделано» на странице
  const reload = async () => {
    apply(await fetchTasks());
    notifyHomeworkChanged();
  };

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      void fetchTasks().then((r) => {
        if (cancelled) return;
        if (r.list) setTasks(r.list);
        setError(r.error);
      });
    load();
    const off = onHomeworkChanged(load);
    return () => {
      cancelled = true;
      off();
    };
  }, [fetchTasks]);

  const { open, closed } = useMemo(() => {
    const list = tasks ?? [];
    const open = list
      .filter((t) => !isClosed(t))
      .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.created_at.localeCompare(b.created_at));
    return { open, closed: list.filter(isClosed) };
  }, [tasks]);
  const overdue = open.filter((t) => isOverdue(t, today)).length;

  return (
    <section id="sec-homework" className="sp-glass scroll-mt-24 rounded-3xl border px-5 py-5 sm:px-6" aria-label="Домашка">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg text-navy">Домашка</h3>
          <p className="text-xs text-muted">
            {tasks === null
              ? "Загрузка…"
              : open.length === 0
                ? "Открытых заданий нет"
                : `${open.length} ${open.length === 1 ? "задание" : open.length < 5 ? "задания" : "заданий"}${overdue ? ` · ${overdue} просрочено` : ""}`}
            {mode === "student" && open.length && !collapsed ? " · сделал — нажми «✓ Я сделал(а)», можно приложить ответ или файл" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === "admin" ? (
            <>
              {standalone ? null : (
                <Link href="/admin/homework" className="rounded-full border border-white/15 px-4 py-1.5 text-sm text-navy hover:border-gold/60">
                  Вся домашка →
                </Link>
              )}
              <Button type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
                {adding ? "Отмена" : "+ Задание"}
              </Button>
            </>
          ) : null}
          {standalone ? null : (
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              aria-expanded={!collapsed}
              aria-controls="homework-body"
              aria-label={collapsed ? "Раскрыть домашку" : "Скрыть домашку"}
              className="min-h-9 rounded-full border border-white/15 px-4 py-1.5 text-sm text-navy transition hover:border-gold/60"
            >
              {collapsed ? "Раскрыть ▼" : "Скрыть ▲"}
            </button>
          )}
        </div>
      </div>

      {error ? <p className="mt-3 text-sm text-burgundy">{error}</p> : null}
      {adding ? (
        <QuickAssign
          studentId={studentId}
          onDone={async () => {
            setAdding(false);
            setCollapsed(false);
            await reload();
          }}
        />
      ) : null}

      <div id="homework-body" hidden={collapsed}>
        {mode === "admin" && tasks?.length ? (
          <AdminDays tasks={tasks} today={today} onChanged={reload} />
        ) : open.length ? (
          <ul className="mt-4 space-y-3">
            {open.map((t) => (
              <TaskCard key={t.id} task={t} mode={mode} today={today} onChanged={reload} />
            ))}
          </ul>
        ) : tasks !== null && !adding && !(mode === "admin" && tasks.length) ? (
          <p className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.06] px-4 py-3 text-sm text-navy">
            {mode === "student" ? "Всё сдано — новых заданий пока нет." : "У ученика нет открытых заданий."}
          </p>
        ) : null}

        {closed.length && mode === "student" ? (
          <div className="mt-4">
            <button type="button" onClick={() => setShowDone((v) => !v)} className="text-sm text-muted hover:text-navy" aria-expanded={showDone}>
              {showDone ? "▲" : "▼"} Принятые задания ({closed.length})
            </button>
            {showDone ? (
              <ul className="mt-2 space-y-2">
                {closed.map((t) => (
                  <TaskCard key={t.id} task={t} mode={mode} today={today} onChanged={reload} compact />
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

const r1 = (n: number) => String(n).replace(".", ",");

/** Итог «домашки дня»: по заданиям с одним сроком — как на встрече (количество, качество, итог из 5). */
function DaySummary({ tasks }: { tasks: HwTask[] }) {
  const grades = tasks.map(gradeOf);
  const graded = grades.filter((g) => g !== null).length;
  const s = meetingHwScore(grades);
  if (!graded) return <span className="text-xs text-muted">не оценено · {tasks.length} {tasks.length === 1 ? "задание" : tasks.length < 5 ? "задания" : "заданий"}</span>;
  const done = grades.filter((g) => g !== null && g !== "x").length;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs" data-testid="hw-day-summary">
      <span className="text-muted">сделано {done} из {graded}</span>
      {s.quality !== null ? <span className="text-muted">· качество {r1(s.quality)}</span> : null}
      <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${s.total !== null && s.total >= 4 ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-300" : s.total !== null && s.total >= 2.5 ? "border-gold/50 bg-gold/10 text-gold" : "border-burgundy/50 bg-burgundy/15 text-[#f3b8c3]"}`}>
        итог {s.total !== null ? r1(s.total) : "—"}/5
      </span>
      {graded < tasks.length ? <span className="text-muted">· оценено {graded} из {tasks.length}</span> : null}
    </span>
  );
}

/** Ментор: задания по дням срока — сверху то, что ещё не оценено; прошлые дни свёрнуты. */
function AdminDays({ tasks, today, onChanged }: { tasks: HwTask[]; today: string; onChanged: () => Promise<void> }) {
  const [showOld, setShowOld] = useState(false);
  const days = useMemo(() => {
    const map = new Map<string, HwTask[]>();
    for (const t of tasks) {
      const k = t.due_date ?? "";
      map.set(k, [...(map.get(k) ?? []), t]);
    }
    return [...map.entries()]
      .map(([due, list]) => ({
        due,
        list: list.sort((a, b) => a.created_at.localeCompare(b.created_at)),
        pending: list.some((t) => gradeOf(t) === null || (gradeOf(t) === "x" && !isClosed(t))),
      }))
      .sort((a, b) => (b.due || "9999").localeCompare(a.due || "9999"));
  }, [tasks]);
  // открытые дни + оценённые за последние 2 недели (видно итог); старше — под «Прошлые дни»
  const recent = addDays(today, -14);
  const active = days.filter((d) => d.pending || !d.due || d.due >= recent);
  const past = days.filter((d) => !active.includes(d));
  const shown = days.filter((d) => active.includes(d) || showOld);
  const hidden = showOld ? 0 : past.length;

  return (
    <div className="mt-4 space-y-5">
      {shown.map((d) => (
        <div key={d.due || "none"} aria-label={`Домашка к ${d.due ? fmtDue(d.due) : "без срока"}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <p className="text-sm font-semibold text-navy">{d.due ? `Домашка к ${fmtDue(d.due)}` : "Без срока"}</p>
            <DaySummary tasks={d.list} />
          </div>
          <ul className="space-y-3">
            {d.list.map((t) => (
              <TaskCard key={t.id} task={t} mode="admin" today={today} onChanged={onChanged} compact={isClosed(t)} />
            ))}
          </ul>
        </div>
      ))}
      {past.length ? (
        <button type="button" onClick={() => setShowOld((v) => !v)} className="text-sm text-muted hover:text-navy" aria-expanded={showOld}>
          {showOld ? "▲ Скрыть прошлые дни" : `▼ Прошлые дни (${hidden})`}
        </button>
      ) : null}
    </div>
  );
}

const GRADES: Exclude<HwGrade, null>[] = ["x", 1, 2, 3, 4, 5];

/** ✗ — не сделано, 1–5 — сделано (качество). Повторный клик по выбранной оценке — снять. */
function GradeButtons({ task, today, run, busy }: { task: HwTask; today: string; run: (fn: () => Promise<void>) => Promise<void>; busy: boolean }) {
  const current = gradeOf(task);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Оценка: ${task.assignment.title}`}>
      <span className="mr-1 text-xs text-muted">Оценка:</span>
      {GRADES.map((g) => {
        const on = current === g;
        const base = "h-8 min-w-8 rounded-full border px-2 text-sm leading-none transition disabled:opacity-50";
        const tone = on
          ? g === "x"
            ? "border-burgundy/60 bg-burgundy/30 text-[#f3b8c3] font-semibold"
            : "border-gold bg-gold text-[#1b2232] font-semibold"
          : "border-white/15 text-navy/80 hover:border-gold/60 hover:text-navy";
        return (
          <button
            key={String(g)}
            type="button"
            disabled={busy}
            aria-pressed={on}
            title={g === "x" ? "Не сделано" : `Сделано, качество ${g} из 5`}
            onClick={() => void run(() => gradeTask(task, on ? null : g, today))}
            className={`${base} ${tone}`}
          >
            {g === "x" ? "✗" : g}
          </button>
        );
      })}
      {task.status === "done" && current === null ? <span className="ml-1 text-xs text-emerald-300">ученик сдал — оцените</span> : null}
    </div>
  );
}

function DueBadge({ task, today }: { task: HwTask; today: string }) {
  if (isClosed(task))
    return <span className="text-xs text-emerald-300">✓ принято{task.quality ? ` · качество ${task.quality}/5` : ""}</span>;
  if (!task.due_date) return <span className="text-xs text-muted">без срока</span>;
  const left = daysBetween(today, task.due_date);
  const tone =
    isOverdue(task, today) ? "bg-burgundy/20 text-[#f3b8c3] border-burgundy/40" : left <= 2 && task.status !== "done" ? "bg-gold/15 text-gold border-gold/40" : "border-white/10 text-muted";
  const text = isOverdue(task, today)
    ? `просрочено · ${fmtDue(task.due_date)}`
    : left === 0
      ? "сегодня"
      : left === 1
        ? "завтра"
        : `до ${fmtDue(task.due_date)}`;
  return <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${tone}`}>{text}</span>;
}

function TaskCard({
  task,
  mode,
  today,
  onChanged,
  compact,
}: {
  task: HwTask;
  mode: "student" | "admin";
  today: string;
  onChanged: () => Promise<void>;
  compact?: boolean;
}) {
  const a = task.assignment;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const href = HW_SECTION_HREF[a.section];
  const closed = isClosed(task);
  const editable = mode === "student" && !closed;
  const hasSubmission = Boolean(task.answer.trim() || task.links.length || task.files.length || task.student_note.trim());

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      await onChanged();
    } catch (e) {
      console.error(e);
      setErr(e instanceof Error && e.message ? e.message : "Не удалось сохранить. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li
      className={`rounded-2xl border px-4 py-3 ${
        isOverdue(task, today) ? "border-burgundy/40 bg-burgundy/[0.06]" : closed ? "border-white/[0.06] opacity-80" : "border-white/10 bg-white/[0.02]"
      }`}
      aria-label={a.title}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-navy">{a.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <DueBadge task={task} today={today} />
            {task.carry_count > 0 && !closed ? (
              <span className={`rounded-full px-2.5 py-0.5 text-xs ${task.carry_count >= 2 ? "bg-burgundy/25 text-[#f3b8c3]" : "bg-gold/15 text-gold"}`}>
                перенесено{task.carry_count > 1 ? ` ×${task.carry_count}` : ""}
              </span>
            ) : null}
            {!closed && task.mentor_mark ? (
              <span className="text-xs text-muted">оценка: {HW_MARK_LABELS[task.mentor_mark].toLowerCase()}</span>
            ) : null}
            {mode === "admin" && !closed ? (
              <span className={`rounded-full border px-2.5 py-0.5 text-xs ${STATUS_STYLE[task.status]}`}>{HW_STATUS_LABELS[task.status]}</span>
            ) : null}
          </div>
        </div>
        {!editable && (!compact || hasSubmission) ? (
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-sm text-gold hover:underline" aria-expanded={open}>
            {open ? "Свернуть" : mode === "admin" ? "Ответ ученика" : "Подробнее"}
          </button>
        ) : null}
      </div>

      {mode === "admin" ? <GradeButtons task={task} today={today} run={run} busy={busy} /> : null}

      {!compact && (a.description || a.resource_url || href) ? (
        <div className="mt-2 space-y-1.5 text-sm">
          {a.description ? <p className="whitespace-pre-line text-navy/90">{a.description}</p> : null}
          <div className="flex flex-wrap gap-3">
            {a.resource_url ? (
              <a href={a.resource_url} target="_blank" rel="noopener noreferrer" className="text-gold hover:underline">
                Материал к заданию ↗
              </a>
            ) : null}
            {href && mode === "student" ? (
              <Link href={href} className="text-gold hover:underline">
                Открыть раздел →
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      {task.mentor_comment ? (
        <p className="mt-2 rounded-xl border border-gold/25 bg-gold/[0.06] px-3 py-2 text-sm text-navy">
          <span className="text-xs uppercase tracking-[0.1em] text-gold">Ментор: </span>
          {task.mentor_comment}
        </p>
      ) : null}

      {editable ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {task.status === "done" ? (
            <>
              <span className="rounded-full border border-emerald-400/50 bg-emerald-400/10 px-3 py-1 text-sm font-medium text-emerald-300">✓ Сдано</span>
              <button type="button" disabled={busy} onClick={() => run(() => updateSubmission(task.id, { status: "todo" }))} className="text-xs text-muted hover:text-navy">
                отменить
              </button>
            </>
          ) : (
            <Button type="button" disabled={busy} onClick={() => run(() => updateSubmission(task.id, { status: "done" }))}>
              ✓ Я сделал(а)
            </Button>
          )}
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-sm text-gold hover:underline" aria-expanded={open}>
            {open ? "Свернуть" : hasSubmission ? "Мой ответ и файлы" : "Приложить ответ, ссылку или файл"}
          </button>
        </div>
      ) : null}

      {open ? (
        editable ? (
          <SubmissionForm task={task} busy={busy} run={run} />
        ) : (
          <SubmissionView task={task} mode={mode} run={run} busy={busy} />
        )
      ) : null}
      {err ? <p className="mt-2 text-sm text-burgundy">{err}</p> : null}
    </li>
  );
}

function SubmissionForm({ task, busy, run }: { task: HwTask; busy: boolean; run: (fn: () => Promise<void>) => Promise<void> }) {
  const [answer, setAnswer] = useState(task.answer);
  const [link, setLink] = useState("");
  const [linkErr, setLinkErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = answer !== task.answer;

  const addLink = () => {
    const url = cleanUrl(link);
    if (!url) {
      setLinkErr("Похоже, это не ссылка");
      return;
    }
    setLinkErr("");
    void run(async () => {
      await updateSubmission(task.id, { links: [...task.links, url].slice(0, 10) });
      setLink("");
    });
  };

  return (
    <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
      <div>
        <p className="mb-1 text-xs uppercase tracking-[0.1em] text-muted">Ответ или вопрос ментору</p>
        <Textarea value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Короткий ответ, или что не получилось" className="min-h-20" aria-label="Ответ" />
      </div>
      <div>
        <p className="mb-1 text-xs uppercase tracking-[0.1em] text-muted">Ссылки на результат</p>
        <LinksList task={task} run={run} removable />
        <div className="flex gap-2">
          <Input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLink();
              }
            }}
            placeholder="Google Docs, Drive, Canva…"
            aria-label="Ссылка"
          />
          <Button type="button" variant="secondary" onClick={addLink} disabled={busy || !link.trim()}>
            Добавить
          </Button>
        </div>
        {linkErr ? <p className="mt-1 text-xs text-burgundy">{linkErr}</p> : null}
      </div>
      <div>
        <p className="mb-1 text-xs uppercase tracking-[0.1em] text-muted">Файлы (до 20 МБ)</p>
        <FilesList task={task} run={run} removable />
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          aria-label="Файл"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            void run(async () => {
              const up = await uploadHwFile(task.student_id, task.id, f);
              await updateSubmission(task.id, { files: [...task.files, up].slice(0, 10) });
            });
          }}
        />
        <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy || task.files.length >= 10}>
          {busy ? "Загрузка…" : "Прикрепить файл"}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy || !dirty} onClick={() => run(() => updateSubmission(task.id, { answer }))}>
          Сохранить ответ
        </Button>
      </div>
    </div>
  );
}

function LinksList({ task, run, removable }: { task: HwTask; run: (fn: () => Promise<void>) => Promise<void>; removable?: boolean }) {
  if (!task.links.length) return null;
  return (
    <ul className="mb-2 space-y-1 text-sm">
      {task.links.map((l, i) => (
        <li key={`${l}-${i}`} className="flex items-center gap-2">
          <a href={l} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-gold hover:underline">
            {l.replace(/^https?:\/\//, "")}
          </a>
          {removable ? (
            <button
              type="button"
              className="text-xs text-muted hover:text-burgundy"
              aria-label="Убрать ссылку"
              onClick={() => run(() => updateSubmission(task.id, { links: task.links.filter((_, j) => j !== i) }))}
            >
              ✕
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function FilesList({ task, run, removable }: { task: HwTask; run: (fn: () => Promise<void>) => Promise<void>; removable?: boolean }) {
  if (!task.files.length) return null;
  const open = async (path: string) => {
    try {
      window.open(await hwFileUrl(path), "_blank", "noopener");
    } catch (e) {
      console.error(e);
    }
  };
  return (
    <ul className="mb-2 space-y-1 text-sm">
      {task.files.map((f) => (
        <li key={f.path} className="flex items-center gap-2">
          <button type="button" onClick={() => void open(f.path)} className="min-w-0 truncate text-left text-gold hover:underline">
            📎 {f.name}
          </button>
          <span className="text-xs text-muted">{fmtSize(f.size)}</span>
          {removable ? (
            <button
              type="button"
              className="text-xs text-muted hover:text-burgundy"
              aria-label={`Убрать файл ${f.name}`}
              onClick={() =>
                run(async () => {
                  await updateSubmission(task.id, { files: task.files.filter((x) => x.path !== f.path) });
                  await removeHwFile(f.path);
                })
              }
            >
              ✕
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function SubmissionView({
  task,
  mode,
  run,
  busy,
}: {
  task: HwTask;
  mode: "student" | "admin";
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
}) {
  const [comment, setComment] = useState(task.mentor_comment);
  const empty = !task.answer.trim() && !task.links.length && !task.files.length && !task.student_note.trim();
  return (
    <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3 text-sm">
      {empty ? <p className="text-muted">Ученик ещё ничего не приложил.</p> : null}
      {task.answer.trim() ? <p className="whitespace-pre-line rounded-xl bg-white/[0.03] px-3 py-2 text-navy">{task.answer}</p> : null}
      <LinksList task={task} run={run} />
      <FilesList task={task} run={run} />
      {task.student_note.trim() ? (
        <p className="text-navy">
          <span className="text-xs uppercase tracking-[0.1em] text-muted">Не получилось: </span>
          {task.student_note}
        </p>
      ) : null}
      {task.submitted_at ? (
        <p className="text-xs text-muted">Отмечено «{HW_STATUS_LABELS[task.status].toLowerCase()}» {new Date(task.submitted_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
      ) : null}
      {mode === "admin" ? (
        <div className="space-y-2 pt-1">
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Комментарий ученику (увидит под заданием)" className="min-h-14" aria-label="Комментарий ментора" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={busy || comment === task.mentor_comment} onClick={() => run(() => setMentorComment(task.id, comment))}>
              Сохранить комментарий
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Убрать задание «${task.assignment.title}» у этого ученика?`)) void run(() => removeItem(task.id));
              }}
            >
              Убрать у ученика
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Ментор в карточке ученика: быстрое задание только ему. */
function QuickAssign({ studentId, onDone }: { studentId: string; onDone: () => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState(addDays(todayLocal(), 14));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="mt-4 space-y-2 rounded-2xl border border-gold/30 bg-gold/[0.04] p-3">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Что сделать" aria-label="Название задания" />
      <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Пояснение (необязательно)" className="min-h-14" aria-label="Пояснение" />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">Срок</span>
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="!w-auto" aria-label="Срок" />
        <Button
          type="button"
          disabled={busy || !title.trim()}
          onClick={async () => {
            setBusy(true);
            setErr("");
            try {
              await assignHomework({ title, description, resourceUrl: "", section: "none", due, groupIds: [], studentIds: [studentId] });
              await onDone();
            } catch (e) {
              console.error(e);
              setErr("Не удалось назначить. Попробуйте ещё раз.");
              setBusy(false);
            }
          }}
        >
          Назначить
        </Button>
        <span className="text-xs text-muted">Задания для группы — на странице «Домашка».</span>
      </div>
      {err ? <p className="text-sm text-burgundy">{err}</p> : null}
    </div>
  );
}
