"use client";

import { useEffect, useMemo, useState } from "react";
import type { StudentCourse } from "@/lib/courses";
import { useSatTheme } from "@/lib/sat-theme";
import {
  ackLesson,
  addDays,
  courseWeek,
  fmtDay,
  hhmm,
  isoDate,
  loadAcks,
  loadStudentSatInfo,
  loadStudentUpcoming,
  type LessonRow,
  type StudentSatInfo,
} from "@/lib/lessons";
import {
  loadComments,
  loadResults,
  mockSortKey,
  pathToTarget,
  studentMocks,
  studentPractices,
  type CommentRow,
  type ResultsData,
} from "@/lib/results";
import {
  computeAchievements,
  loadHomeworkLessons,
  loadMyMarks,
  loadOfficial,
  type MyMark,
  type OfficialResult,
} from "@/lib/sat-student";
import { AchievementsCompact, CardHead, CommentsList, HomeworkPreview } from "@/components/sat/StudentSatParts";
import { hwStudentStatus, SiteHomeworkRows } from "@/components/sat/SiteHomework";
import { loadMyHomework, type MyHomework } from "@/lib/hw-site";
import { lessonEventType, SAT_COLORS, SAT_EVENT_LABELS } from "@/lib/sat-colors";
import { MyTests } from "@/components/tests/MyTests";
import { StudentSatStats } from "@/components/sat/StudentSatStats";
import { Redo } from "@/components/sat/Redo";
import {
  buildScheduleItems,
  endTime,
  ScheduleLegend,
  ScheduleList,
} from "@/components/sat/StudentSchedule";
import { loadMyTests, type MyTest } from "@/lib/tests";
import { useLive } from "@/lib/live";

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function daysBetween(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T12:00:00Z`).getTime() -
      new Date(`${from}T12:00:00Z`).getTime()) /
      86400000,
  );
}

/** Цвета разделов: Verbal и Math различимы и в светлой теме. */
const VERBAL = "#4f6bd8";
const MATH = "#2a9d8f";

/** Вкладка SAT в кабинете ученика. Обращение — на «вы». */
export function SatCourseTab({
  course,
  studentId,
}: {
  course: StudentCourse;
  studentId: string;
}) {
  useSatTheme(true);
  const today = isoDate(new Date());
  const [info, setInfo] = useState<StudentSatInfo | null>(null);
  const [schedule, setSchedule] = useState<LessonRow[]>([]);
  const [homework, setHomework] = useState<LessonRow[]>([]);
  // домашки на сайте (решать)
  const [siteHw, setSiteHw] = useState<MyHomework[]>([]);
  const [results, setResults] = useState<ResultsData | null>(null);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [official, setOfficial] = useState<OfficialResult[]>([]);
  const [marks, setMarks] = useState<MyMark[]>([]);
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [rev, setRev] = useState(0);
  const [tests, setTests] = useState<MyTest[]>([]);
  const [statsOpen, setStatsOpen] = useState(false);
  // динамика по мокам открыта сразу; ученик может её скрыть
  const [showChart, setShowChart] = useState(true);
  // учитель добавил урок, домашку или результаты — вкладка обновится сама
  useLive(
    [
      "lessons",
      "lesson_marks",
      "practices",
      "practice_results",
      "mocks",
      "mock_results",
      "sat_comments",
    ],
    () => setRev((r) => r + 1),
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadStudentSatInfo(studentId),
      loadStudentUpcoming(today, addDays(today, 27)),
      loadResults().catch(() => null),
      loadComments(studentId).catch(() => [] as CommentRow[]),
      loadOfficial(studentId).catch(() => [] as OfficialResult[]),
      loadMyMarks(studentId),
      loadHomeworkLessons(today, 20),
      loadMyTests(),
      loadMyHomework(),
    ]).then(([i, u, r, c, o, mk, hw, ts, sh]) => {
      if (cancelled) return;
      setInfo(i);
      const sat = u.filter((l) => l.groups?.course_id === "sat");
      setSchedule(sat);
      void loadAcks(
        sat.filter((l) => l.kind === "office_hours").map((l) => l.id),
      ).then((m) => {
        if (!cancelled) setAcked(new Set(Array.from(m.keys())));
      });
      setResults(r);
      setComments(c.filter((x) => x.visibility === "family"));
      setOfficial(o);
      setMarks(mk);
      setHomework(hw);
      setTests(ts);
      setSiteHw(sh);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId, today, rev]);

  const left = course.sat_date ? daysBetween(today, course.sat_date) : null;
  const upcomingSat = left !== null && left >= 0;
  const week = courseWeek(
    info?.stream_starts_on ?? null,
    info?.weeks_total ?? null,
    today,
  );
  const mocks = useMemo(
    () => (results ? studentMocks(studentId, results) : []),
    [results, studentId],
  );
  const practices = useMemo(
    () => (results ? studentPractices(studentId, results) : []),
    [results, studentId],
  );
  const achievements = useMemo(
    () =>
      results
        ? computeAchievements({
            marks,
            mocks,
            official,
            practiceResults: results.practiceResults,
            practices: results.practices,
            studentId,
            target: course.target_score,
          })
        : [],
    [results, marks, mocks, official, studentId, course.target_score],
  );

  const target = course.target_score;
  const points: Point[] = [
    ...mocks.map((m) => ({
      key: m.mock.id,
      label: m.mock.title,
      date: m.mock.mock_date,
      sort: mockSortKey(m.mock),
      verbal: m.result.verbal ?? 0,
      math: m.result.math ?? 0,
      total: m.result.total ?? 0,
      official: false,
    })),
    ...official.map((o) => ({
      key: o.id,
      label: "SAT",
      date: o.exam_date,
      sort: o.exam_date,
      verbal: o.verbal,
      math: o.math,
      total: o.total,
      official: true,
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  const last = points.at(-1) ?? null;
  const path = pathToTarget(
    points[0]?.total ?? null,
    last?.total ?? null,
    target,
  );

  // На главной — только эта неделя; всё расписание — на отдельной странице
  const weekItems = buildScheduleItems(
    schedule,
    tests,
    today,
    addDays(today, 6),
  );
  const onAck = async (id: string) => {
    await ackLesson(id);
    setAcked((prev) => new Set(prev).add(id));
  };

  // Ближайшие занятия: ещё не закончившиеся сегодня и дальше
  const nowHm = new Date().toTimeString().slice(0, 5);
  const nextLessons = schedule
    .filter((l) => l.lesson_date > today || (l.lesson_date === today && endTime(l.starts_at, l.duration_min ?? 90) > nowHm))
    .slice(0, 3);
  const first = points[0] ?? null;
  const earnedCount = achievements.filter((a) => a.earned).length;
  const SCHEDULE_LIMIT = 8;

  return (
    <div className="space-y-4">
      {/* 1. Шапка: группа и срок · цель (всего, Verbal, Math) · посещаемость, домашки, награды */}
      <section className="sp-glass grid overflow-hidden rounded-3xl border p-0 lg:grid-cols-[1.1fr_1.7fr_1fr]">
        <div className="px-5 py-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-muted">
            {course.group_name ?? "Группа назначается"}
            {course.stream_name ? ` · ${course.stream_name}` : ""}
          </p>
          <p className="mt-1.5 text-sm text-muted">
            Учитель: <span className="text-navy">{course.teacher_name ?? "назначается"}</span>
            {course.curator_name ? (
              <>
                {" "}
                · куратор: <span className="text-navy">{course.curator_name}</span>
              </>
            ) : null}
          </p>
          <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
            <span className="text-5xl font-light leading-none tracking-tight text-gold">{upcomingSat ? left : "—"}</span>
            <span className="text-sm text-muted">
              {upcomingSat ? `дней до SAT · ${fmt(course.sat_date)}` : course.sat_date ? `SAT был ${fmt(course.sat_date)}` : "дата SAT не назначена"}
            </span>
          </p>
          {week ? (
            <div className="mt-4">
              <p className="text-xs text-muted">{week.week === 0 ? "Курс ещё не начался" : `Неделя ${week.week} из ${week.total}`}</p>
              <div className="mt-1.5 h-1.5 rounded-full bg-navy/10">
                <div className="h-1.5 rounded-full bg-gold" style={{ width: `${Math.round((100 * week.week) / week.total)}%` }} />
              </div>
            </div>
          ) : null}
        </div>

        <div className="border-t border-navy/10 bg-gold/[0.05] px-5 py-5 lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.14em] text-muted">{last ? "Результат" : "Цель"}</p>
            <button
              type="button"
              onClick={() => setStatsOpen((v) => !v)}
              aria-expanded={statsOpen}
              className="text-sm text-gold hover:underline"
            >
              {statsOpen ? "Свернуть статистику ▲" : "Вся статистика ▼"}
            </button>
          </div>
          {last ? (
            <>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-5xl font-light leading-none tracking-tight text-navy">{last.total}</span>
                <span className="text-base text-muted">из 1600</span>
                {first && points.length > 1 && last.total - first.total !== 0 ? (
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${last.total > first.total ? "bg-emerald-500/10 text-emerald-700" : "bg-burgundy/10 text-burgundy"}`}>
                    {last.total > first.total ? "+" : ""}
                    {last.total - first.total} с начала
                  </span>
                ) : null}
              </p>
              <p className="mt-1 text-xs text-muted">
                по {last.official ? "официальному SAT" : last.label}
                {target ? (
                  <>
                    {" "}
                    · цель <span className="font-semibold text-gold">{target}</span>
                  </>
                ) : null}
              </p>
              {path !== null && target ? (
                <div className="mt-3">
                  <div className="h-2.5 rounded-full bg-navy/10">
                    <div className="h-2.5 rounded-full bg-gold" style={{ width: `${path}%` }} />
                  </div>
                  <p className="mt-1 flex justify-between text-[11px] text-muted">
                    <span>старт {first?.total ?? "—"}</span>
                    <span className={last.total >= target ? "font-semibold text-emerald-700" : ""}>
                      {last.total >= target ? "цель достигнута" : `осталось ${target - last.total}`}
                    </span>
                    <span>{target}</span>
                  </p>
                </div>
              ) : null}
              <div className="mt-3 grid grid-cols-2 gap-3">
                <SectionScore label="Verbal" color={VERBAL} now={last.verbal} start={first?.verbal ?? null} best={Math.max(...points.map((x) => x.verbal))} />
                <SectionScore label="Math" color={MATH} now={last.math} start={first?.math ?? null} best={Math.max(...points.map((x) => x.math))} />
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-5xl font-light leading-none tracking-tight text-gold">{target ?? "—"}</p>
              <p className="mt-2 text-sm text-muted">
                {target ? "Результат появится после первого пробного экзамена." : "Цель поставит учитель."}
              </p>
            </>
          )}
        </div>

        <div className="flex items-center justify-around gap-2 border-t border-navy/10 px-4 py-5 lg:border-l lg:border-t-0">
          <Ring label="Посещаемость" pct={info?.attendance_pct ?? null} />
          <Ring label="Домашки" pct={info?.homework_pct ?? null} />
          {info?.words_marked ? (
            <Ring label="Слова" pct={info.words_avg != null ? Math.round((Number(info.words_avg) / 3) * 100) : null} text={`♥ ${Number(info.words_avg ?? 0).toFixed(1)}`} />
          ) : null}
          <Ring
            label="Achievements"
            pct={achievements.length ? Math.round((100 * earnedCount) / achievements.length) : null}
            text={achievements.length ? `${earnedCount}/${achievements.length}` : "—"}
            good
          />
        </div>
      </section>

      {/* Вся статистика — во всю ширину под шапкой, колонки ниже не перестраиваются */}
      {statsOpen && results ? (
        <section className="sp-rise sp-glass rounded-3xl border border-gold/50 px-5 py-5 sm:px-6" aria-label="Вся статистика">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-lg text-navy">Вся статистика</h3>
            <button type="button" onClick={() => setStatsOpen(false)} className="text-sm text-muted hover:text-navy">
              Закрыть
            </button>
          </div>
          <StudentSatStats studentId={studentId} results={results} target={target} forStudent />
        </section>
      ) : null}

      {/* 2. Сегодня: ближайшие занятия · домашка · комментарии учителя (у каждого — лимит и «все →») */}
      <div className="grid items-start gap-3 lg:grid-cols-3">
        <section className="rounded-3xl border border-[#3b6fd8]/30 bg-[#3b6fd8]/[0.05] px-5 py-4" aria-label="Ближайшие занятия">
          <CardHead title="Ближайшие занятия" href="/dashboard/schedule" more="Расписание" />
          {nextLessons.length ? (
            <ul className="mt-3 space-y-2">
              {nextLessons.map((l, i) => {
                const type = lessonEventType(l);
                return (
                  <li key={l.id} className="flex items-center gap-3 rounded-xl border-l-4 bg-white/70 px-3 py-2" style={{ borderLeftColor: SAT_COLORS[type] }}>
                    <span className="w-20 shrink-0 text-xs text-muted">
                      <span className={`block font-semibold ${i === 0 ? "text-navy" : ""}`}>{dayLabel(l.lesson_date, today)}</span>
                      {hhmm(l.starts_at)}
                    </span>
                    <span className="min-w-0 text-sm text-navy">
                      <span className="block truncate font-medium">
                        {SAT_EVENT_LABELS[type]}
                        {l.title ? ` · ${l.title}` : ""}
                      </span>
                      {l.topic ? <span className="block truncate text-xs text-muted">{l.topic}</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">Ближайших занятий нет.</p>
          )}
        </section>
        <section className="rounded-3xl border border-gold/35 bg-gold/[0.05] px-5 py-4" aria-label="Домашнее задание">
          <CardHead title="Домашнее задание" href="/dashboard/homework" more="Вся домашка" />
          <SiteHomeworkRows items={siteHw.filter((h) => hwStudentStatus(h).open).slice(0, 2)} compact />
          <HomeworkPreview lessons={homework} marks={marks} limit={Math.max(1, 3 - Math.min(2, siteHw.filter((h) => hwStudentStatus(h).open).length))} />
        </section>
        <section className="rounded-3xl border border-burgundy/20 bg-burgundy/[0.04] px-5 py-4" aria-label="Комментарии учителя">
          <CardHead title="Комментарии учителя" href={comments.length > 2 ? "/dashboard/comments" : undefined} more={`Все (${comments.length})`} />
          <CommentsList comments={comments} limit={2} clamp />
        </section>
      </div>

      {/* 3. Слева: тесты, что перерешать, динамика. Справа: расписание на 7 дней, награды */}
      <div className="grid items-start gap-3 lg:grid-cols-5">
        <div className="min-w-0 space-y-3 lg:col-span-3">
          <MyTests limit={3} />
          <Redo practices={practices} results={results} limit={5} />
          {showChart ? (
            <MockChart points={points} target={target} official={official} onHide={() => setShowChart(false)} />
          ) : (
            <section className="sp-glass flex items-center justify-between gap-3 rounded-3xl border px-5 py-3">
              <span>
                <span className="block text-base text-navy">Динамика: моки и официальный SAT</span>
                <span className="block text-xs text-muted">Скрыта — откройте, когда захотите.</span>
              </span>
              <button
                type="button"
                onClick={() => setShowChart(true)}
                className="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-gold-ink hover:opacity-90"
              >
                Показать
              </button>
            </section>
          )}
        </div>
        <div className="order-first min-w-0 space-y-3 lg:order-none lg:col-span-2">
          <section className="sp-glass rounded-3xl border px-5 py-4">
            <CardHead
              title="Расписание · 7 дней"
              href="/dashboard/schedule"
              more={weekItems.length > SCHEDULE_LIMIT ? `Всё (${weekItems.length})` : "Всё расписание"}
            />
            <div className="mt-1">
              <ScheduleLegend items={weekItems.slice(0, SCHEDULE_LIMIT)} />
            </div>
            <div className="mt-3">
              {weekItems.length ? (
                <ScheduleList items={weekItems.slice(0, SCHEDULE_LIMIT)} today={today} acked={acked} onAck={onAck} compact />
              ) : (
                <p className="text-sm text-muted">На этой неделе ничего нет.</p>
              )}
            </div>
          </section>
          <AchievementsCompact list={achievements} />
        </div>
      </div>

      <p className="text-xs text-muted">
        Здесь видны только ваши данные. Результаты других учеников и внутренние заметки учителей вам не показываются.
      </p>
    </div>
  );
}

function dayLabel(d: string, today: string): string {
  if (d === today) return "Сегодня";
  if (d === addDays(today, 1)) return "Завтра";
  return new Date(`${d}T00:00:00`).toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" });
}

/** Раздел в цели: сейчас, полоска до 800, рост с начала и лучший результат. */
function SectionScore({ label, color, now, start, best }: { label: string; color: string; now: number; start: number | null; best: number }) {
  const diff = start !== null ? now - start : 0;
  return (
    <div>
      <p className="flex items-baseline justify-between text-xs">
        <span className="font-semibold" style={{ color }}>
          {label}
        </span>
        <span className="text-muted">из 800</span>
      </p>
      <p className="mt-0.5 flex items-baseline gap-2">
        <span className="text-2xl font-light text-navy">{now || "—"}</span>
        {diff ? (
          <span className={`text-xs font-semibold ${diff > 0 ? "text-emerald-700" : "text-burgundy"}`}>
            {diff > 0 ? "+" : ""}
            {diff}
          </span>
        ) : null}
      </p>
      <div className="mt-1 h-1.5 rounded-full bg-navy/10">
        <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, Math.round((100 * now) / 800))}%`, background: color }} />
      </div>
      {best > now ? <p className="mt-1 text-[11px] text-muted">лучший {best}</p> : null}
    </div>
  );
}

/** Кольцо: меньше 80% — красное, 100% — зелёное (для наград — всегда зелёное). */
function Ring({ label, pct, text, good = false }: { label: string; pct: number | null; text?: string; good?: boolean }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const color = pct === null ? "#cbd2dc" : good || pct >= 100 ? "#1f9d63" : pct < 80 ? "#a12a3d" : "#8a6d2a";
  return (
    <div className="text-center text-[11px] text-muted" aria-label={`${label}: ${text ?? (pct === null ? "нет данных" : `${pct}%`)}`}>
      <svg width="68" height="68" viewBox="0 0 64 64" className="mx-auto mb-1" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(31,42,60,0.08)" strokeWidth="7" />
        {pct !== null ? (
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${(c * Math.min(100, Math.max(0, pct))) / 100} ${c}`}
            transform="rotate(-90 32 32)"
          />
        ) : null}
        <text x="32" y="36.5" textAnchor="middle" fontSize={text && text.length > 4 ? 12 : 14} fontWeight="600" fill={color}>
          {text ?? (pct === null ? "—" : `${pct}%`)}
        </text>
      </svg>
      {label}
    </div>
  );
}

// ---------- Динамика по мокам и официальному SAT ----------

interface Point {
  key: string;
  label: string;
  date: string | null;
  sort: string;
  verbal: number;
  math: number;
  total: number;
  official: boolean;
}

function MockChart({
  points,
  target,
  official,
  onHide,
}: {
  points: Point[];
  target: number | null;
  official: OfficialResult[];
  onHide: () => void;
}) {
  const max = 1600;
  return (
    <section className="sp-glass rounded-3xl border px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg text-navy">
            Динамика: моки и официальный SAT
          </h3>
          <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <i
                className="inline-block h-3 w-3 rounded"
                style={{ background: VERBAL }}
              />{" "}
              Verbal
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i
                className="inline-block h-3 w-3 rounded"
                style={{ background: MATH }}
              />{" "}
              Math
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-3 w-3 rounded border-2 border-gold" />{" "}
              официальный SAT
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onHide}
          className="text-sm text-muted hover:text-navy"
        >
          скрыть
        </button>
      </div>

      {points.length ? (
        <>
          <div className="relative mt-8 h-52">
            {target ? (
              <div
                className="absolute inset-x-0 z-10 border-t border-dashed border-burgundy"
                style={{ bottom: `${(target / max) * 100}%` }}
              >
                <span className="absolute -top-5 right-0 text-xs font-semibold text-burgundy">
                  Цель {target}
                </span>
              </div>
            ) : null}
            <div className="absolute inset-0 flex items-end gap-3">
              {points.map((p) => (
                <div
                  key={p.key}
                  className="flex h-full min-w-0 flex-1 flex-col justify-end"
                  title={`${p.official ? "Официальный SAT" : p.label}: Verbal ${p.verbal}, Math ${p.math}`}
                >
                  <p className="mb-1 text-center text-sm font-semibold text-navy">
                    {p.total}
                  </p>
                  <div
                    className={`overflow-hidden rounded-t-lg ${p.official ? "ring-2 ring-gold ring-offset-2" : ""}`}
                    style={{ height: `${(p.total / max) * 100}%` }}
                  >
                    <div
                      className="flex items-center justify-center text-[11px] font-semibold text-white"
                      style={{
                        height: `${(p.math / p.total) * 100}%`,
                        background: MATH,
                      }}
                    >
                      {p.math}
                    </div>
                    <div
                      className="flex items-center justify-center text-[11px] font-semibold text-white"
                      style={{
                        height: `${(p.verbal / p.total) * 100}%`,
                        background: VERBAL,
                      }}
                    >
                      {p.verbal}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-2 flex gap-3">
            {points.map((p) => (
              <div key={p.key} className="min-w-0 flex-1 text-center">
                <p
                  className={`truncate text-sm ${p.official ? "font-semibold text-gold" : "text-navy"}`}
                >
                  {p.official ? "Официальный SAT" : p.label}
                </p>
                <p className="text-xs text-muted">{fmtDay(p.date)}</p>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-4 text-sm text-muted">
          Моков пока не было.
        </p>
      )}

      {official.length ? (
        <ul className="mt-4 space-y-1 text-xs text-muted">
          {official.map((o) => (
            <li key={o.id} className="flex items-center gap-2">
              Официальный SAT {fmtDay(o.exam_date)}: {o.total} (Verbal{" "}
              {o.verbal}, Math {o.math})
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-xs text-muted">
        Результаты моков и официального SAT вносит учитель.
      </p>
    </section>
  );
}

// ---------- Расписание ----------

// ---------- Домашка ----------

// ---------- Что перерешать: все темы, раскрываются ----------

