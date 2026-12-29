"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MyTasks } from "@/components/tasks/MyTasks";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { useAuth } from "@/context/AuthContext";
import { friendly } from "@/lib/groups";
import {
  WORDS,
  lessonSubject,
  addDays,
  addExtraLesson,
  ATTENDANCE,
  deleteLesson,
  fmtDay,
  hhmm,
  HOMEWORK,
  isMyLesson,
  isoDate,
  LESSON_KIND_LABELS,
  lessonTeacher,
  loadAcks,
  loadGroupRoster,
  loadOhNotes,
  loadPrevLesson,
  loadRoster,
  loadWeek,
  MARK_WINDOW_DAYS,
  mondayOf,
  saveMarks,
  saveOhNotes,
  setLessonStudents,
  updateLesson,
  WEEKDAYS,
  type LessonKind,
  type LessonRow,
  type RosterMark,
  type WeekData,
} from "@/lib/lessons";
import { canManageSat, canOpenGroups, canRunExtra } from "@/lib/staff";
import { ExtraRequests } from "@/components/sat/ExtraRequests";
import { loadHwMarksForLesson } from "@/lib/hw-site";
import { SatAttention } from "@/components/SatAttention";
import { useLive } from "@/lib/live";
import { useDraft } from "@/lib/draft";
import { lessonEventType, SAT_COLORS, SAT_EVENT_LABELS } from "@/lib/sat-colors";
import { StudentDigestPanel } from "@/components/StudentDigestPanel";
import { endTime } from "@/components/sat/StudentSchedule";
import { lastOhFeedback, loadStudentDigest, ohDraft, type Digest } from "@/lib/student-digest";

type Run = (fn: () => Promise<void>, done?: string) => Promise<boolean>;

// цвета учителей не совпадают с цветами мока, практиса, инфосессии и office hours
const TEACHER_COLORS = ["#1e3a8a", "#0f766e", "#a21caf", "#334155", "#4d7c0f"];

/** Одни данные — две страницы: «Главная» (уведомления) и «Расписание» (только занятия). */
export function LessonsView({ mode }: { mode: "home" | "schedule" }) {
  return (
    <Suspense fallback={null}>
      <Lessons mode={mode} />
    </Suspense>
  );
}

function Lessons({ mode }: { mode: "home" | "schedule" }) {
  const home = mode === "home";
  const router = useRouter();
  const { user } = useAuth();
  // ссылка из таблицы «Attendance & HW»: сразу нужное занятие с отметками
  const query = useSearchParams();
  const linked = query.get("lesson");
  const fromGroup = query.get("from");
  const today = isoDate(new Date());
  const manager = canManageSat(user);
  const [weekStart, setWeekStart] = useDraft("lessons:week", mondayOf(today), /^\d{4}-\d{2}-\d{2}$/.test(query.get("date") ?? "") ? mondayOf(query.get("date") as string) : undefined);
  const [data, setData] = useState<WeekData | null>(null);
  // Пока не выбрано вручную: руководителю и старшему учителю — все группы, остальным — свои
  const [scopeChoice, setScope] = useDraft<"mine" | "all" | null>("lessons:scope", null);
  const scope = scopeChoice ?? (manager ? "all" : "mine");
  const [openId, setOpenId] = useDraft<string | null>("lessons:open", null, linked ?? undefined);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [extraOpen, setExtraOpen] = useDraft("lessons:adding", false);
  const [attentionKey, setAttentionKey] = useState(0);

  const weekEnd = addDays(weekStart, 6);
  // Подгружаем и неделю, и последние 2 недели — для блока «Не отмечено»
  const from = weekStart < addDays(today, -14) ? weekStart : addDays(today, -14);
  const to = weekEnd > today ? weekEnd : today;

  const load = useCallback(async () => {
    try {
      setData(await loadWeek(from, to));
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, [from, to]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  // учитель добавил занятие или поставил отметки — у всех открытых страниц обновится само
  useLive(["lessons", "lesson_marks", "group_staff"], () => {
    void load();
    setAttentionKey((k) => k + 1);
  });

  const run: Run = useCallback(
    async (fn, done) => {
      setError("");
      setNotice("");
      try {
        await fn();
        if (done) setNotice(done);
        await load();
        setAttentionKey((k) => k + 1);
        return true;
      } catch (err) {
        setError(friendly((err as Error).message));
        return false;
      }
    },
    [load],
  );

  const userId = user?.id ?? "";
  // «Мои» — занятия, которые ведёт сам (с учётом замен), и все занятия групп, где он куратор:
  // куратор отмечает посещения за всю группу, даже если сам ведёт в ней один предмет.
  const mine = useCallback(
    (l: LessonRow) => {
      if (!data) return false;
      const curates = data.staffLinks.some(
        (s) => s.group_id === l.group_id && s.user_id === userId && s.role === "curator" && s.starts_on <= l.lesson_date && (!s.ends_on || s.ends_on >= l.lesson_date),
      );
      if (curates) return true;
      // мок, практис, инфосессия группы — видят все учителя этой группы
      const ev = lessonEventType(l);
      if ((ev === "mock" || ev === "partial" || ev === "practice" || ev === "info_session") && isMyLesson(l, data.staffLinks, userId)) return true;
      const teaches = data.staffLinks.some((s) => s.user_id === userId && s.role === "teacher") || data.lessons.some((x) => x.teacher_id === userId);
      return teaches ? lessonTeacher(l, data.staffLinks) === userId : isMyLesson(l, data.staffLinks, userId);
    },
    [data, userId],
  );
  const visible = useMemo(() => {
    if (!data) return [];
    return data.lessons.filter((l) => !l.groups?.archived && (scope === "all" || mine(l)));
  }, [data, scope, mine]);
  // В «Все группы» у каждого учителя свой цвет
  const teacherColors = useMemo(() => {
    const map = new Map<string, string>();
    if (!data) return map;
    const ids = [...new Set(data.lessons.map((l) => lessonTeacher(l, data.staffLinks)).filter((x): x is string => !!x))];
    ids.sort((a, b) => (data.staff.find((s) => s.user_id === a)?.full_name ?? "").localeCompare(data.staff.find((s) => s.user_id === b)?.full_name ?? "", "ru"));
    ids.forEach((id, i) => map.set(id, TEACHER_COLORS[i % TEACHER_COLORS.length]));
    return map;
  }, [data]);

  const week = visible.filter((l) => l.lesson_date >= weekStart && l.lesson_date <= weekEnd);
  const unmarked = visible.filter(
    (l) =>
      l.status === "planned" &&
      (l.kind ?? "lesson") === "lesson" &&
      l.lesson_date <= today &&
      l.lesson_date >= addDays(today, -MARK_WINDOW_DAYS) &&
      !data?.marked.get(l.id) &&
      (manager || mine(l)),
  );
  const openLesson = (id: string, date: string | null) => router.push(`/admin/lessons?lesson=${id}${date ? `&date=${date}` : ""}`);
  const open = data?.lessons.find((l) => l.id === openId) ?? null;
  const staffName = (id: string | null) => (id ? (data?.staff.find((s) => s.user_id === id)?.full_name ?? "—") : "не назначен");
  const editableGroups = (data?.groups ?? []).filter(
    (g) =>
      !g.archived &&
      (manager || (data?.staffLinks ?? []).some((l) => l.group_id === g.id && l.user_id === userId && (!l.ends_on || l.ends_on >= today))),
  );

  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
            <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">{home ? "Главная" : "Расписание"}</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              {home ? "Ваши задачи, что требует внимания, занятия без отметок и заявки на доп. занятия." : "Занятия создаются из расписания групп."}{home ? null : " "}
              {home ? null : <> Отметки: присутствие и ДЗ — пара нажатий на ученика; если опоздал, можно указать минуты. Исправить отметки можно в любой день после занятия.</>}
            </p>
          </div>
          {!home && editableGroups.length ? (
            <Button type="button" variant={extraOpen ? "secondary" : "primary"} onClick={() => setExtraOpen((v) => !v)}>
              {extraOpen ? "Отмена" : "+ Добавить занятие: office hours, инфосессия, мок"}
            </Button>
          ) : null}
        </div>

        {error ? <div className="rounded-2xl border border-burgundy/30 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</div> : null}
        {notice ? <div className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold">{notice}</div> : null}

        {home ? (
          <>
            <div className="peer space-y-6 empty:hidden">
        {userId ? <MyTasks userId={userId} today={today} /> : null}

        {data && userId ? (
          <SatAttention
            today={today}
            hide={["unmarked"]}
            reloadKey={attentionKey}
            scope={{ userId, wide: manager, isMine: mine }}
            onOpenLesson={openLesson}
          />
        ) : null}

        {unmarked.length ? (
          <section className="rounded-3xl border border-gold/40 bg-gold/[0.07] px-5 py-5 sm:px-6">
            <h3 className="text-lg text-navy">Не отмечено · {unmarked.length}</h3>
            <p className="mt-1 text-sm text-muted">Эти занятия прошли (или идут сегодня), а отметок нет.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {unmarked.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => openLesson(l.id, l.lesson_date)}
                  className="rounded-2xl border border-white/15 bg-black/10 px-3 py-2 text-left text-sm transition hover:border-gold/60"
                >
                  <span className="block text-navy">
                    {fmtDay(l.lesson_date)} · {hhmm(l.starts_at)}
                  </span>
                  <span className="block text-xs text-muted">
                    {l.groups?.name} · {l.title || "занятие"}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <ExtraRequests groups={editableGroups} canRun={canRunExtra(user)} today={today} run={run} />
            </div>
            {data ? <p className="hidden rounded-3xl border border-navy/10 px-5 py-5 text-sm text-muted peer-empty:block">Новых уведомлений нет.</p> : null}
          </>
        ) : null}

        {!home && extraOpen ? (
          <ExtraForm
            groups={editableGroups}
            today={today}
            curatorOf={(gid) => {
              const c = (data?.staffLinks ?? []).find((l) => l.group_id === gid && l.role === "curator" && (!l.ends_on || l.ends_on >= today));
              return c ? staffName(c.user_id) : "";
            }}
            onSubmit={async (input) => {
              const label = input.kind === "office_hours" ? "Office hours добавлены" : `${LESSON_KIND_LABELS[input.kind]} — добавлено`;
              const groupsText = input.groupIds.length > 1 ? ` · групп: ${input.groupIds.length}` : "";
              const ok = await run(async () => {
                for (const groupId of input.groupIds) await addExtraLesson({ ...input, groupId });
              }, `${label}: ${fmtDay(input.date)}, ${input.time}${groupsText}`);
              if (ok) setExtraOpen(false);
              return ok;
            }}
          />
        ) : null}

        {home ? null : (
          <>
        <section className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setWeekStart(addDays(weekStart, -7))} className="rounded-full border border-white/15 px-3 py-1.5 text-sm text-navy hover:border-gold/60" aria-label="Прошлая неделя">
                ←
              </button>
              <h3 className="text-lg text-navy">
                {weekStart === mondayOf(today) ? "Эта неделя" : `${fmtDay(weekStart)} — ${fmtDay(weekEnd)}`}
              </h3>
              <button type="button" onClick={() => setWeekStart(addDays(weekStart, 7))} className="rounded-full border border-white/15 px-3 py-1.5 text-sm text-navy hover:border-gold/60" aria-label="Следующая неделя">
                →
              </button>
              {weekStart !== mondayOf(today) ? (
                <button type="button" onClick={() => setWeekStart(mondayOf(today))} className="text-sm text-muted underline-offset-2 hover:text-navy hover:underline">
                  сегодня
                </button>
              ) : null}
            </div>
            <div className="flex rounded-full border border-white/10 p-1 text-sm">
              {(["mine", "all"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={scope === s}
                  onClick={() => setScope(s)}
                  className={`rounded-full px-4 py-1.5 transition ${scope === s ? "bg-gold font-semibold text-gold-ink" : "text-muted hover:text-navy"}`}
                >
                  {s === "mine" ? "Мои" : "Все группы"}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-7">
            {WEEKDAYS.map((label, i) => {
              const day = addDays(weekStart, i);
              const items = week.filter((l) => l.lesson_date === day);
              const isToday = day === today;
              return (
                <div key={day} className="min-w-0">
                  <p className={`text-xs font-semibold ${isToday ? "text-gold" : "text-muted"}`}>
                    {label} {Number(day.slice(8))}
                    {isToday ? " · сегодня" : ""}
                  </p>
                  <div className="mt-2 space-y-2">
                    {items.length === 0 ? <p className="text-xs text-muted/60">—</p> : null}
                    {items.map((l) => {
                      const marked = data?.marked.get(l.id) ?? 0;
                      const cancelled = l.status === "cancelled";
                      const oh = l.kind !== "lesson" && l.kind !== undefined;
                      const tid = data ? lessonTeacher(l, data.staffLinks) : null;
                      const ev = lessonEventType(l);
                      // «Все группы» — у предметных занятий цвет учителя; мок, практис, инфосессия, office hours — всегда свой цвет
                      const subjectLesson = ev === "math" || ev === "verbal" || ev === "lesson";
                      const color = scope === "all" && tid && subjectLesson ? teacherColors.get(tid) : SAT_COLORS[ev];
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setOpenId((id) => (id === l.id ? null : l.id))}
                          aria-pressed={openId === l.id}
                          style={
                            color && openId !== l.id
                              ? { borderColor: `${color}80`, borderLeftColor: color, borderLeftWidth: 5, background: `${color}14` }
                              : color
                                ? { borderLeftColor: color, borderLeftWidth: 5 }
                                : undefined
                          }
                          title={tid ? `${subjectLesson ? "Ведёт" : "Проводит"}: ${staffName(tid)}` : undefined}
                          className={`w-full rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                            openId === l.id
                              ? "border-gold bg-gold/15"
                              : oh
                                ? "border-violet-500/40 bg-violet-500/10 hover:border-violet-500/70"
                                : isToday
                                ? "border-gold/40 bg-white/[0.06] hover:border-gold"
                                : "border-white/10 bg-white/[0.03] hover:border-white/30"
                          } ${cancelled ? "opacity-50" : ""}`}
                        >
                          <span className={`block font-semibold tabular-nums text-navy ${cancelled ? "line-through" : ""}`}>
                            {hhmm(l.starts_at)}–{endTime(l.starts_at, l.duration_min ?? 90)}
                          </span>
                          <span className="block truncate text-navy">{l.groups?.name}</span>
                          <span className="block truncate text-muted">
                            {l.kind === "office_hours"
                              ? `Office hours${l.title && l.title !== "Office hours" ? ` · ${l.title}` : ""}${l.student_ids?.length ? ` · для ${l.student_ids.length} уч.` : ""}`
                              : l.kind === "info_session" || l.kind === "mock"
                                ? `${SAT_EVENT_LABELS[ev]}${l.title ? ` · ${l.title}` : ""}`
                                : l.title || "занятие"}
                          </span>
                          <span className="mt-1 block">
                            {oh ? null : cancelled ? (
                              <span className="text-muted">отменено</span>
                            ) : marked ? (
                              <span className="text-emerald-300">✓ отмечено</span>
                            ) : l.lesson_date < today || (l.lesson_date === today && endTime(l.starts_at, l.duration_min ?? 90) <= new Date().toTimeString().slice(0, 5)) ? (
                              // занятие прошло, а отметок нет — ярко, чтобы не забыть
                              <span className="inline-block rounded-md px-2 py-0.5 text-xs font-bold" style={{ background: "#c0392b", color: "#fff" }}>
                                не отмечено
                              </span>
                            ) : null}
                            {l.teacher_id ? <span className="block text-sky-200">замена</span> : null}
                            {l.moved_from ? <span className="block text-sky-200">перенесено</span> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          {scope === "all" && teacherColors.size ? (
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/10 pt-3 text-xs text-muted" aria-label="Цвета учителей">
              <span>Кто ведёт:</span>
              {[...teacherColors].map(([id, c]) => (
                <span key={id} className="inline-flex items-center gap-1.5 text-navy">
                  <span className="inline-block h-3 w-3 rounded-sm" style={{ background: c }} />
                  {staffName(id)}
                </span>
              ))}
              <span className="ml-2">Своим цветом:</span>
              {(["practice", "mock", "info_session"] as const).map((t) => (
                <span key={t} className="inline-flex items-center gap-1.5 text-navy">
                  <span className="inline-block h-3 w-3 rounded-sm" style={{ background: SAT_COLORS[t] }} />
                  {SAT_EVENT_LABELS[t]}
                </span>
              ))}
              <span>— проводит куратор группы;</span>
              <span className="inline-flex items-center gap-1.5 text-navy">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: SAT_COLORS.office_hours }} />
                {SAT_EVENT_LABELS.office_hours}
              </span>
            </div>
          ) : null}
          {data && week.length === 0 ? (
            <p className="mt-4 text-sm text-muted">
              {scope === "mine" ? "На этой неделе у вас нет занятий. Переключитесь на «Все группы» или задайте расписание на странице групп." : "Занятий нет — задайте расписание групп на странице «SAT · группы»."}
            </p>
          ) : null}
        </section>

        {open && open.id === linked ? <ScrollHere key={open.id} /> : null}
        {open && open.id === linked && fromGroup ? (
          <Link href={`/admin/results?group=${fromGroup}&view=attendance`} className="inline-block text-sm text-gold hover:underline">
            ← Вернуться к таблице Attendance & HW
          </Link>
        ) : null}
        {open && data ? (
          <LessonPanel
            key={open.id}
            lesson={open}
            data={data}
            today={today}
            teacherName={staffName(lessonTeacher(open, data.staffLinks))}
            run={run}
            onClose={() => setOpenId(null)}
          />
        ) : null}
          </>
        )}
      </div>
    </RequireAuth>
  );
}

/** Прокрутить к занятию, открытому по ссылке */
function ScrollHere() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // блоки сверху (задачи, «требует внимания») догружаются — прокручиваем ещё раз
    const go = () => ref.current?.scrollIntoView({ block: "start" });
    go();
    const t = [400, 1200].map((ms) => window.setTimeout(go, ms));
    return () => t.forEach((x) => window.clearTimeout(x));
  }, []);
  return <span ref={ref} className="block scroll-mt-24" />;
}

function Chips<T extends string>({
  options,
  value,
  onChange,
  disabled,
  name,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T | null) => void;
  disabled: boolean;
  name: string;
}) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={name}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? null : o.value)}
            className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed ${
              on ? "bg-gold text-gold-ink" : "border border-white/15 text-muted hover:border-white/40 hover:text-navy"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function LessonPanel({
  lesson,
  data,
  today,
  teacherName,
  run,
  onClose,
}: {
  lesson: LessonRow;
  data: WeekData;
  today: string;
  teacherName: string;
  run: Run;
  onClose: () => void;
}) {
  const [loaded, setRoster] = useState<RosterMark[] | null>(null);
  // несохранённые тема, домашка и отметки остаются, если уйти на другую страницу и вернуться
  const [topic, setTopic, forgetTopic] = useDraft(`lesson:${lesson.id}:topic`, lesson.topic);
  const [homework, setHomework, forgetHomework] = useDraft(`lesson:${lesson.id}:hw`, lesson.homework ?? "");
  const [noHomework, setNoHomework, forgetNoHomework] = useDraft(`lesson:${lesson.id}:nohw`, Boolean(lesson.no_homework));
  const [marksDraft, setMarksDraft, forgetMarks] = useDraft<Record<string, Partial<RosterMark>>>(`lesson:${lesson.id}:marks`, {});
  const unsaved = Object.keys(marksDraft).length > 0 || topic !== lesson.topic || homework !== (lesson.homework ?? "") || noHomework !== Boolean(lesson.no_homework);
  // на прошлом занятии ДЗ не задавали — колонку «ДЗ прошлого занятия» не заполняем
  const [prevNoHw, setPrevNoHw] = useState(false);
  const officeHours = lesson.kind === "office_hours";
  // инфосессия и мок — без отметок посещаемости и ДЗ
  const noMarks = lesson.kind === "info_session" || lesson.kind === "mock";
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<"none" | "move" | "sub">("none");
  const [moveDate, setMoveDate] = useState(lesson.lesson_date);
  const [moveTime, setMoveTime] = useState(hhmm(lesson.starts_at));
  const [subId, setSubId] = useState(lesson.teacher_id ?? "");
  const [loadError, setLoadError] = useState("");
  // отметки ДЗ подставлены по домашке на сайте (название домашки)
  const [hwAuto, setHwAuto] = useState("");

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadRoster(lesson.id), loadHwMarksForLesson(lesson.id)])
      .then(([r, hw]) => {
        if (cancelled) return;
        // ДЗ по домашке на сайте: пустые отметки заполняем сами, учитель может поправить
        const filled = r.map((x) => (!x.homework && hw.get(x.student_id) ? { ...x, homework: hw.get(x.student_id)!.status } : x));
        setHwAuto(r.some((x) => !x.homework && hw.get(x.student_id)) ? Array.from(new Set(Array.from(hw.values()).map((v) => v.titles))).join(", ") : "");
        setRoster(filled);
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [lesson.id]);

  useEffect(() => {
    let cancelled = false;
    void loadPrevLesson(lesson).then((p) => {
      if (!cancelled) setPrevNoHw(Boolean(p?.noHomework));
    });
    return () => {
      cancelled = true;
    };
  }, [lesson]);

  const future = lesson.lesson_date > today;
  // слова (1–3 «жизни») — только на Verbal
  const verbal = lessonSubject(`${lesson.title ?? ""} ${topic}`) === "verbal";
  const cancelled = lesson.status === "cancelled";
  const canMark = !future && !cancelled;
  const roster = useMemo(() => loaded?.map((r) => ({ ...r, ...marksDraft[r.student_id] })) ?? null, [loaded, marksDraft]);
  const set = (id: string, patch: Partial<RosterMark>) => setMarksDraft((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const candidates = data.staff.filter((s) => s.active && s.roles.some((r) => r.startsWith("sat_") || r === "head"));

  return (
    <section className="sp-rise sp-glass rounded-3xl border border-gold/30 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-gold">
            {fmtDay(lesson.lesson_date)} · {hhmm(lesson.starts_at)} · {lesson.duration_min} мин
          </p>
          <h3 className={`mt-1 text-2xl font-light text-navy ${cancelled ? "line-through" : ""}`}>
            {lesson.groups?.name} · {lesson.title || "занятие"}
          </h3>
          <p className="mt-1 text-sm text-muted">
            Учитель: <span className="text-navy">{teacherName}</span>
            {lesson.teacher_id ? <span className="text-sky-200"> (замена)</span> : null}
            {lesson.moved_from ? <span> · перенесено с {lesson.moved_from}</span> : null}
            {cancelled ? <span className="text-burgundy"> · отменено</span> : null}
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-muted hover:text-navy">
          Закрыть
        </button>
      </div>

      {future ? <p className="mt-4 text-sm text-muted">Отметки можно поставить в день занятия.</p> : null}
      {loadError ? <p className="mt-4 text-sm text-burgundy">{loadError}</p> : null}

      {officeHours ? (
        <p className="mt-4 rounded-2xl bg-violet-500/10 px-4 py-3 text-sm text-navy">
          Это office hours: в посещаемость не идут. Отметьте, кто пришёл, и напишите короткую обратную связь — её видят только учителя и руководители, ученики нет.
        </p>
      ) : null}

      {officeHours && !cancelled && roster ? (
        <OhInvite lesson={lesson} roster={roster} run={run} />
      ) : null}

      {officeHours && !cancelled && roster ? (
        <OfficeHoursNotes lessonId={lesson.id} roster={roster} future={future} initialHomework={lesson.homework ?? ""} run={run} label={`${lesson.groups?.name}, ${fmtDay(lesson.lesson_date)}`} />
      ) : null}

      {!cancelled && !officeHours && !noMarks ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <Label htmlFor="topic">Тема занятия</Label>
            <Input id="topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Проценты" />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="homework">Домашнее задание к следующему занятию</Label>
              <label className="mb-1.5 flex items-center gap-2 text-sm text-navy">
                <input type="checkbox" checked={noHomework} onChange={(e) => setNoHomework(e.target.checked)} />
                Сегодня без ДЗ
              </label>
            </div>
            {noHomework ? (
              <p className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-muted">
                Домашку не задаём. На следующем занятии колонку «ДЗ прошлого занятия» заполнять не нужно — в процент ДЗ это занятие не войдёт.
              </p>
            ) : (
              <>
                <Textarea
                  id="homework"
                  value={homework}
                  onChange={(e) => setHomework(e.target.value)}
                  placeholder={"Практис по процентам, задачи 1–15\nСсылки можно вставлять — у ученика они станут кликабельными"}
                  className="min-h-20"
                />
                <p className="mt-1 text-xs text-muted">Ученик увидит это в кабинете как «что сделать к следующему занятию».</p>
              </>
            )}
          </div>
        </div>
      ) : null}

      {roster && !cancelled && !officeHours && !noMarks ? (
        roster.length === 0 ? (
          <p className="mt-4 text-sm text-muted">В группе на эту дату нет учеников.</p>
        ) : (
          <>
            {canMark ? (
              <button
                type="button"
                onClick={() => roster.forEach((r) => (r.attendance ? undefined : set(r.student_id, { attendance: "present" })))}
                className="mt-4 rounded-full border border-white/15 px-3 py-1.5 text-xs text-navy hover:border-gold/60"
              >
                Всем без отметки — «был»
              </button>
            ) : null}
            {hwAuto ? (
              <p className="mt-3 rounded-xl border border-gold/30 bg-gold/[0.06] px-3 py-2 text-xs text-navy">
                «ДЗ прошлого занятия» заполнено по домашке на сайте ({hwAuto}) — проверьте и сохраните.
              </p>
            ) : null}
            <div className="mt-3 overflow-x-auto rounded-2xl border border-white/10">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] text-left text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="px-4 py-2.5 font-normal">Ученик</th>
                    <th className="px-4 py-2.5 font-normal">Присутствие</th>
                    <th className="px-4 py-2.5 font-normal">ДЗ прошлого занятия{prevNoHw ? <span className="block normal-case tracking-normal text-muted/80">не задавали</span> : null}</th>
                    {verbal ? <th className="px-4 py-2.5 font-normal">Слова</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {roster.map((r) => (
                    <tr key={r.student_id} className="border-b border-white/[0.04]">
                      <td className="px-4 py-2.5 text-navy">
                        {r.full_name}
                        <span className="block text-xs text-muted">{r.class_name}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Chips name={`Присутствие: ${r.full_name}`} options={ATTENDANCE} value={r.attendance} disabled={!canMark} onChange={(v) => set(r.student_id, { attendance: v })} />
                          {r.attendance === "late" ? (
                            <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
                              на
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={3}
                                placeholder="—"
                                aria-label={`Минут опоздания: ${r.full_name}`}
                                className="h-7 w-11 rounded-lg border border-navy/25 bg-transparent text-center text-xs font-semibold tabular-nums text-navy focus:border-gold focus:outline-none"
                                value={r.late_min ?? ""}
                                disabled={!canMark}
                                onChange={(e) => {
                                  const n = Number(e.target.value.replace(/\D/g, ""));
                                  set(r.student_id, { late_min: n ? Math.min(n, 300) : null });
                                }}
                              />
                              мин
                            </label>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        {prevNoHw && !r.homework ? (
                          <span className="text-xs text-muted">ДЗ не задавали</span>
                        ) : (
                          <Chips name={`ДЗ: ${r.full_name}`} options={HOMEWORK} value={r.homework} disabled={!canMark} onChange={(v) => set(r.student_id, { homework: v })} />
                        )}
                      </td>
                      {verbal ? (
                        <td className="px-4 py-2.5">
                          <Chips
                            name={`Слова: ${r.full_name}`}
                            options={WORDS}
                            value={r.words != null ? (String(r.words) as "0" | "1" | "2" | "3") : null}
                            disabled={!canMark}
                            onChange={(v) => set(r.student_id, { words: v ? (Number(v) as 0 | 1 | 2 | 3) : null })}
                          />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canMark ? (
              <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  if (await run(() => saveMarks(lesson.id, topic, roster, homework, noHomework), `Отметки сохранены: ${lesson.groups?.name}, ${fmtDay(lesson.lesson_date)}`)) {
                    setRoster(roster);
                    setMarksDraft({});
                    [forgetTopic, forgetHomework, forgetNoHomework, forgetMarks].forEach((f) => f());
                  }
                  setBusy(false);
                }}
              >
                {busy ? "Сохраняю…" : "Сохранить отметки"}
              </Button>
              {unsaved && !busy ? <span className="text-xs text-burgundy">Есть несохранённые изменения</span> : null}
              </div>
            ) : null}
          </>
        )
      ) : !cancelled && !loadError ? (
        <p className="mt-4 text-sm text-muted">Загрузка учеников…</p>
      ) : null}

      {/* замена, перенос, отмена — для любого прошедшего или будущего занятия */}
        <div className="mt-5 border-t border-white/[0.07] pt-4">
          <div className="flex flex-wrap gap-2">
            {!cancelled ? (
              <>
                <SmallButton active={action === "move"} onClick={() => setAction((a) => (a === "move" ? "none" : "move"))}>
                  Перенести
                </SmallButton>
                <SmallButton active={action === "sub"} onClick={() => setAction((a) => (a === "sub" ? "none" : "sub"))}>
                  Замена учителя
                </SmallButton>
              </>
            ) : null}
            <SmallButton
              danger={!cancelled}
              onClick={() => {
                if (!cancelled && !window.confirm("Отменить занятие? Отметки (если есть) сохранятся, но в посещаемость оно не войдёт.")) return;
                void run(() => updateLesson(lesson.id, { status: cancelled ? "planned" : "cancelled" }), cancelled ? "Занятие возвращено" : "Занятие отменено");
              }}
            >
              {cancelled ? "Вернуть занятие" : "Отменить"}
            </SmallButton>
            {!lesson.slot_id ? (
              <SmallButton
                danger
                onClick={() => {
                  if (!window.confirm("Удалить это внеплановое занятие вместе с отметками?")) return;
                  void run(async () => {
                    await deleteLesson(lesson.id);
                    onClose();
                  }, "Занятие удалено");
                }}
              >
                Удалить
              </SmallButton>
            ) : null}
          </div>

          {action === "move" ? (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div>
                <Label htmlFor="move-date">Новая дата</Label>
                <Input id="move-date" type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} className="w-44" />
              </div>
              <div>
                <Label htmlFor="move-time">Время</Label>
                <Input id="move-time" type="time" value={moveTime} onChange={(e) => setMoveTime(e.target.value)} className="w-32" />
              </div>
              <Button
                type="button"
                disabled={!moveDate || !moveTime}
                onClick={() =>
                  void run(
                    () =>
                      updateLesson(lesson.id, {
                        lesson_date: moveDate,
                        starts_at: moveTime,
                        moved_from: lesson.moved_from || `${fmtDay(lesson.lesson_date)} ${hhmm(lesson.starts_at)}`,
                      }),
                    `Занятие перенесено на ${fmtDay(moveDate)}, ${moveTime}`,
                  )
                }
              >
                Перенести
              </Button>
            </div>
          ) : null}

          {action === "sub" ? (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div>
                <Label htmlFor="sub-teacher">Кто ведёт это занятие</Label>
                <Select id="sub-teacher" value={subId} onChange={(e) => setSubId(e.target.value)} className="w-64">
                  <option value="">Учитель группы (без замены)</option>
                  {candidates.map((s) => (
                    <option key={s.user_id} value={s.user_id}>
                      {s.full_name}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                type="button"
                onClick={() =>
                  void run(
                    () => updateLesson(lesson.id, { teacher_id: subId || null }),
                    subId ? `Замена: ${candidates.find((c) => c.user_id === subId)?.full_name ?? ""}` : "Замена снята",
                  )
                }
              >
                Сохранить
              </Button>
              <p className="text-xs text-muted">Заменяющий учитель увидит занятие у себя и сможет его отметить.</p>
            </div>
          ) : null}
        </div>

    </section>
  );
}

/** Office hours: кто пришёл + обратная связь по каждому (только сотрудники) + домашка по желанию. */
function OfficeHoursNotes({
  lessonId,
  roster,
  future,
  initialHomework,
  run,
  label,
}: {
  lessonId: string;
  roster: RosterMark[];
  future: boolean;
  initialHomework: string;
  run: Run;
  label: string;
}) {
  const [loaded, setRows] = useState<{ student_id: string; full_name: string; class_name: string; attended: boolean; comment: string }[] | null>(null);
  const [draft, setDraft] = useDraft<Record<string, Partial<{ attended: boolean; comment: string }>>>(`oh-notes:${lessonId}`, {});
  const rows = loaded?.map((r) => ({ ...r, ...draft[r.student_id] })) ?? null;
  const [homework, setHomework, forgetHomework] = useDraft(`oh-notes:${lessonId}:hw`, initialHomework);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadOhNotes(lessonId).then((notes) => {
      if (cancelled) return;
      const by = new Map(notes.map((n) => [n.student_id, n]));
      setRows(
        roster.map((r) => ({
          student_id: r.student_id,
          full_name: r.full_name,
          class_name: r.class_name,
          attended: by.get(r.student_id)?.attended ?? false,
          comment: by.get(r.student_id)?.comment ?? "",
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [lessonId, roster]);

  if (future) return <p className="mt-4 text-sm text-muted">Отметить, кто пришёл, можно в день office hours.</p>;
  if (!rows) return <p className="mt-4 text-sm text-muted">Загрузка…</p>;
  const set = (id: string, patch: Partial<{ attended: boolean; comment: string }>) => setDraft((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const came = rows.filter((r) => r.attended).length;

  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm text-muted">Пришли: {came} из {rows.length}</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.student_id} className={`grid gap-2 rounded-2xl border px-3 py-2 sm:grid-cols-[14rem_minmax(0,1fr)] ${r.attended ? "border-violet-500/40 bg-violet-500/[0.05]" : "border-white/10"}`}>
            <label className="flex items-center gap-2 text-sm text-navy">
              <input type="checkbox" checked={r.attended} onChange={(e) => set(r.student_id, { attended: e.target.checked })} aria-label={`Пришёл: ${r.full_name}`} />
              <span>
                {r.full_name}
                <span className="block text-xs text-muted">{r.class_name}</span>
              </span>
            </label>
            <Textarea
              value={r.comment}
              onChange={(e) => set(r.student_id, { comment: e.target.value, attended: r.attended || Boolean(e.target.value.trim()) })}
              placeholder={r.attended ? "С чем пришёл, что разобрали, что посоветовали" : "Если пришёл — отметьте и напишите обратную связь"}
              className="min-h-12"
              aria-label={`Обратная связь: ${r.full_name}`}
            />
            <OhStudentDigest
              lessonId={lessonId}
              studentId={r.student_id}
              name={r.full_name}
              onDraft={(text) => set(r.student_id, { comment: r.comment.trim() ? `${r.comment.trim()}\n${text}` : text, attended: true })}
            />
          </li>
        ))}
      </ul>
      <div>
        <Label htmlFor="oh-homework">Домашнее задание (по желанию)</Label>
        <Textarea id="oh-homework" value={homework} onChange={(e) => setHomework(e.target.value)} placeholder="Если задали что-то на office hours — ученики группы увидят это в «Домашнем задании»" className="min-h-16" />
      </div>
      <Button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          if (await run(() => saveOhNotes(lessonId, rows, homework), `Office hours сохранены: ${label}`)) {
            setRows(rows);
            setDraft({});
            forgetHomework();
          }
          setBusy(false);
        }}
      >
        {busy ? "Сохраняю…" : "Сохранить"}
      </Button>
    </div>
  );
}

function SmallButton({ children, onClick, danger = false, active = false }: { children: string; onClick: () => void; danger?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs transition ${
        danger
          ? "border-burgundy/40 text-burgundy hover:bg-burgundy/10"
          : active
            ? "border-gold bg-gold/15 text-navy"
            : "border-white/15 text-navy hover:border-gold/60 hover:bg-white/5"
      }`}
    >
      {children}
    </button>
  );
}

function ExtraForm({
  groups,
  today,
  curatorOf,
  onSubmit,
}: {
  groups: { id: string; name: string }[];
  today: string;
  /** кто проводит мок/инфосессию в группе — куратор */
  curatorOf: (groupId: string) => string;
  onSubmit: (input: { groupIds: string[]; date: string; time: string; duration: number; title: string; kind: LessonKind; studentIds: string[] | null }) => Promise<boolean>;
}) {
  // обычное доп. занятие теперь — заявка куратору (блок «Доп. занятия»), здесь — office hours, инфосессии и моки
  const [kind, setKind, f1] = useDraft<LessonKind>("addlesson:kind", "office_hours");
  const [forWhom, setForWhom, f2] = useDraft<"all" | "some">("addlesson:for", "all");
  const [members, setMembers] = useState<{ student_id: string; full_name: string }[]>([]);
  const [pickedIds, setPickedIds, f3] = useDraft<string[]>("addlesson:picked", []);
  const picked = new Set(pickedIds);
  const setPicked = (s: Set<string>) => setPickedIds([...s]);
  const [groupId, setGroupId, f4] = useDraft("addlesson:group", groups[0]?.id ?? "");
  // мок и инфосессия — сразу для нескольких групп (по умолчанию для всех)
  const [groupList, setGroupList, f5] = useDraft<string[]>("addlesson:groups", groups.map((g) => g.id));
  const groupIds = new Set(groupList);
  const setGroupIds = (s: Set<string>) => setGroupList([...s]);
  const multi = kind !== "office_hours";
  const [date, setDate, f6] = useDraft("addlesson:date", today);
  const [time, setTime, f7] = useDraft("addlesson:time", "17:00");
  const [duration, setDuration, f8] = useDraft("addlesson:dur", "90");
  const [title, setTitle, f9] = useDraft("addlesson:title", "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (kind !== "office_hours" || !groupId) return;
    let cancelled = false;
    void loadGroupRoster(groupId).then((r) => {
      if (cancelled) return;
      setMembers(r);
    });
    return () => {
      cancelled = true;
    };
  }, [kind, groupId]);
  return (
    <section className="sp-rise grid gap-4 rounded-3xl border border-gold/25 bg-[#162030] px-5 py-5 sm:grid-cols-6 sm:px-6">
      <div className="sm:col-span-6">
        <Label htmlFor="ex-kind">Вид</Label>
        <Select id="ex-kind" value={kind} onChange={(e) => setKind(e.target.value as LessonKind)} className="sm:w-56">
          <option value="office_hours">Office hours</option>
          <option value="info_session">Инфосессия</option>
          <option value="mock">Мок (экзамен)</option>
        </Select>
      </div>
      {multi ? (
        <div className="sm:col-span-6">
          <Label>Группы</Label>
          <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label="Группы">
            <button
              type="button"
              onClick={() => setGroupIds(groupIds.size === groups.length ? new Set() : new Set(groups.map((g) => g.id)))}
              className={`rounded-full border px-3 py-1.5 font-semibold ${groupIds.size === groups.length ? "border-gold bg-gold/15 text-navy" : "border-white/15 text-navy"}`}
            >
              Все группы
            </button>
            {groups.map((g) => (
              <label key={g.id} className={`flex items-center gap-2 rounded-full border px-3 py-1.5 ${groupIds.has(g.id) ? "border-gold bg-gold/10 text-navy" : "border-white/15 text-navy"}`}>
                <input
                  type="checkbox"
                  checked={groupIds.has(g.id)}
                  onChange={(e) => {
                    const n = new Set(groupIds);
                    if (e.target.checked) n.add(g.id);
                    else n.delete(g.id);
                    setGroupIds(n);
                  }}
                />
                {g.name}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted">
            Проводит куратор группы:{" "}
            {groups
              .filter((g) => groupIds.has(g.id))
              .map((g) => `${g.name} — ${curatorOf(g.id) || "куратор не назначен"}`)
              .join("; ") || "выберите группы"}
          </p>
        </div>
      ) : (
        <div className="sm:col-span-2">
          <Label htmlFor="ex-group">Группа</Label>
          <Select id="ex-group" value={groupId} onChange={(e) => { setGroupId(e.target.value); setPickedIds([]); }}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div>
        <Label htmlFor="ex-date">Дата</Label>
        <Input id="ex-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="ex-time">Время</Label>
        <Input id="ex-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="ex-dur">Минут</Label>
        <Input id="ex-dur" value={duration} inputMode="numeric" onChange={(e) => setDuration(e.target.value.replace(/\D/g, "").slice(0, 3))} />
      </div>
      <div>
        <Label htmlFor="ex-title">Название</Label>
        <Input id="ex-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "office_hours" ? "Вопросы по Math" : kind === "mock" ? "Mock test 1" : "Как устроен SAT"} />
      </div>
      {kind === "office_hours" ? (
        <div className="sm:col-span-6">
          <Label>Для кого</Label>
          <div className="flex flex-wrap gap-2 text-sm">
            {(
              [
                ["all", "Вся группа"],
                ["some", "Выбранные ученики"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className={`flex items-center gap-2 rounded-full border px-3 py-1.5 ${forWhom === k ? "border-gold bg-gold/10 text-navy" : "border-white/15 text-navy"}`}>
                <input type="radio" name="oh-for" checked={forWhom === k} onChange={() => setForWhom(k)} />
                {label}
              </label>
            ))}
          </div>
          {forWhom === "some" ? (
            <StudentPicker members={members} picked={picked} onChange={setPicked} />
          ) : null}
        </div>
      ) : null}
      <div className="sm:col-span-6">
        <Button
          type="button"
          disabled={busy || (multi ? !groupIds.size : !groupId) || !date || !time || Number(duration) < 15 || (kind === "office_hours" && forWhom === "some" && !picked.size)}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({
              groupIds: multi ? groups.filter((g) => groupIds.has(g.id)).map((g) => g.id) : [groupId],
              date,
              time,
              duration: Number(duration),
              title,
              kind,
              studentIds: kind === "office_hours" && forWhom === "some" ? Array.from(picked) : null,
            });
            if (ok) [f1, f2, f3, f4, f5, f6, f7, f8, f9].forEach((f) => f());
            setBusy(false);
          }}
        >
          {busy ? "Добавляю…" : kind === "office_hours" ? "Добавить office hours" : `Добавить: ${LESSON_KIND_LABELS[kind].toLowerCase()}`}
        </Button>
      </div>
    </section>
  );
}

function StudentPicker({
  members,
  picked,
  onChange,
}: {
  members: { student_id: string; full_name: string }[];
  picked: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  if (!members.length) return <p className="mt-2 text-sm text-muted">В группе пока нет учеников.</p>;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {members.map((m) => (
        <label
          key={m.student_id}
          className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${picked.has(m.student_id) ? "border-violet-500 bg-violet-500/10 text-navy" : "border-white/15 text-navy"}`}
        >
          <input
            type="checkbox"
            checked={picked.has(m.student_id)}
            onChange={(e) => {
              const n = new Set(picked);
              if (e.target.checked) n.add(m.student_id);
              else n.delete(m.student_id);
              onChange(n);
            }}
          />
          {m.full_name}
        </label>
      ))}
    </div>
  );
}

/** Office hours: для кого (вся группа или 1–3 ученика) и кто отметил «Прочитал». */
function OhInvite({ lesson, roster, run }: { lesson: LessonRow; roster: RosterMark[]; run: Run }) {
  const initial = lesson.student_ids ?? null;
  const [forWhom, setForWhom] = useState<"all" | "some">(initial?.length ? "some" : "all");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initial ?? []));
  const [acks, setAcks] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadAcks([lesson.id]).then((m) => {
      if (!cancelled) setAcks(m.get(lesson.id) ?? new Map());
    });
    return () => {
      cancelled = true;
    };
  }, [lesson.id]);

  const invited = initial?.length ? roster.filter((r) => initial.includes(r.student_id)) : roster;
  const unread = invited.filter((r) => !acks.has(r.student_id));
  const changed =
    (forWhom === "all" ? null : Array.from(picked).sort().join(",")) !== (initial?.length ? [...initial].sort().join(",") : null);

  return (
    <div className="mt-4 rounded-2xl border border-violet-500/30 bg-violet-500/[0.05] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-navy">Для кого:</span>
        {(
          [
            ["all", "вся группа"],
            ["some", "выбранные ученики"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className={`flex items-center gap-2 rounded-full border px-3 py-1 ${forWhom === k ? "border-violet-500 bg-violet-500/10" : "border-white/15"} text-navy`}>
            <input type="radio" name={`oh-${lesson.id}`} checked={forWhom === k} onChange={() => setForWhom(k)} />
            {label}
          </label>
        ))}
        {changed ? (
          <Button
            type="button"
            disabled={busy || (forWhom === "some" && !picked.size)}
            onClick={async () => {
              setBusy(true);
              await run(() => setLessonStudents(lesson.id, forWhom === "all" ? null : Array.from(picked)), "Сохранено: кому назначены office hours");
              setBusy(false);
            }}
          >
            Сохранить
          </Button>
        ) : null}
      </div>
      {forWhom === "some" ? (
        <StudentPicker members={roster.map((r) => ({ student_id: r.student_id, full_name: r.full_name }))} picked={picked} onChange={setPicked} />
      ) : null}
      <p className="mt-3 text-sm text-navy">
        Прочитали {invited.length - unread.length} из {invited.length}
        {unread.length ? <span className="text-muted"> · ещё нет: {unread.map((r) => r.full_name).join(", ")}</span> : null}
      </p>
    </div>
  );
}

/** Сводка по ученику в office hours — открывается по кнопке, с прошлой обратной связи по office hours. */
function OhStudentDigest({ lessonId, studentId, name, onDraft }: { lessonId: string; studentId: string; name: string; onDraft: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [digest, setDigest] = useState<Digest | null>(null);
  useEffect(() => {
    if (!open || digest) return;
    let cancelled = false;
    void lastOhFeedback(studentId, lessonId)
      .then((last) => loadStudentDigest(studentId, last))
      .then((d) => {
        if (!cancelled) setDigest(d);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, digest, studentId, lessonId]);
  return (
    <div className="sm:col-span-2">
      <div className="flex flex-wrap gap-3 text-xs">
        <button type="button" onClick={() => setOpen((v) => !v)} className="text-gold hover:underline" aria-expanded={open}>
          {open ? "Скрыть сводку" : `Сводка: ${name}`}
        </button>
        {open && digest ? (
          <button type="button" onClick={() => onDraft(ohDraft(digest))} className="text-navy hover:underline">
            Черновик в заметку
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-2">
          <StudentDigestPanel digest={digest} />
        </div>
      ) : null}
    </div>
  );
}
