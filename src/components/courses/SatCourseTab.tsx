"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import type { StudentCourse } from "@/lib/courses";
import { useSatTheme } from "@/lib/sat-theme";
import {
  ackLesson,
  addDays,
  courseWeek,
  fmtDay,
  isoDate,
  loadAcks,
  loadStudentSatInfo,
  loadStudentUpcoming,
  loadNextMock,
  hhmm,
  type LessonRow,
  type StudentSatInfo,
} from "@/lib/lessons";
import { SAT_COLORS } from "@/lib/sat-colors";
import {
  loadComments,
  loadResults,
  mockSortKey,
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
import { AchievementsCompact, CardHead, HomeworkPreview } from "@/components/sat/StudentSatParts";
import { loadMyExtraLessons, type MyExtraLesson } from "@/lib/extra";
import { loadMySatTeachers, loadSatFeedback, type SatFeedback, type SatTeacher } from "@/lib/sat-feedback";
import { hwStudentStatus, SiteHomeworkRows } from "@/components/sat/SiteHomework";
import { loadMyHomework, type MyHomework } from "@/lib/hw-site";
import { MyTests } from "@/components/tests/MyTests";
import { StudentSatStats } from "@/components/sat/StudentSatStats";
import { ScorePath, ScoreScale } from "@/components/sat/ScoreProgress";
import { Redo } from "@/components/sat/Redo";
import {
  buildScheduleItems,
  nextDaysItems,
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
  const [feedback, setFeedback] = useState<SatFeedback[]>([]);
  const [teachers, setTeachers] = useState<SatTeacher[]>([]);
  const [extras, setExtras] = useState<MyExtraLesson[]>([]);
  const [nextMock, setNextMock] = useState<Awaited<ReturnType<typeof loadNextMock>>>(null);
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
      loadSatFeedback(studentId),
      loadMySatTeachers(),
      loadMyExtraLessons(),
      loadNextMock(today),
    ]).then(([i, u, r, c, o, mk, hw, ts, sh, fb, th, ex, nm]) => {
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
      setFeedback(fb);
      setTeachers(th);
      setExtras(ex);
      setNextMock(nm);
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
  // «Мои результаты» — только моки; официальный SAT — своим окошком слева
  const mockPoints = points.filter((p) => !p.official);
  const last = mockPoints.at(-1) ?? null;
  const lastOfficial = official.length ? [...official].sort((a, b) => a.exam_date.localeCompare(b.exam_date)).at(-1) ?? null : null;
  const bestOfficial = official.length ? Math.max(...official.map((o) => o.total)) : null;

  // На главной — сегодня и следующий день с занятиями; всё расписание — на отдельной странице
  const nowHm = new Date().toTimeString().slice(0, 5);
  const nearItems = nextDaysItems(buildScheduleItems(schedule, tests, today, addDays(today, 27), extras), today, nowHm);
  const onAck = async (id: string) => {
    try {
      await ackLesson(id);
      setAcked((prev) => new Set(prev).add(id));
    } catch (err) {
      // в предпросмотре сотрудника отметка не сохраняется — просто ничего не меняем
      console.warn((err as Error).message);
    }
  };

  // баллы и официальный SAT ведут в «Всю статистику»
  const openStats = () => {
    setStatsOpen(true);
    window.setTimeout(() => document.getElementById("sat-stats")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };

  const first = mockPoints[0] ?? null;
  // Главный балл — лучший за всё время; последний мок — рядом, мельче
  const best = mockPoints.length ? mockPoints.reduce((a, b) => (b.total > a.total ? b : a)) : null;
  const openSiteHw = siteHw.filter((h) => hwStudentStatus(h).open);
  const HW_LIMIT = 3;
  const earnedCount = achievements.filter((a) => a.earned).length;
  // средний % практисов с первой попытки
  const practiceAvg = (() => {
    if (!results) return null;
    const max = new Map(results.practices.map((p) => [p.id, p.max_score]));
    const pcts = results.practiceResults
      .filter((r) => r.student_id === studentId && r.attempt === 1 && (max.get(r.practice_id) ?? 0) > 0)
      .map((r) => (100 * r.correct) / (max.get(r.practice_id) as number));
    return pcts.length ? Math.round(pcts.reduce((x, y) => x + y, 0) / pcts.length) : null;
  })();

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
          {/* окошки: следующий мок и следующий SAT с днями до него */}
          <div className="mt-4 grid gap-2">
            {/* ближайший мок — выделен, чтобы ученик точно видел дату */}
            <Link href="/dashboard/schedule" className="block rounded-2xl border px-4 py-3 transition hover:shadow-md" style={{ borderColor: `${SAT_COLORS.mock}55`, background: `${SAT_COLORS.mock}0f` }} aria-label="Следующий мок">
              <p className="text-[11px] uppercase tracking-[0.12em]" style={{ color: SAT_COLORS.mock }}>
                Следующий мок
              </p>
              {nextMock ? (
                <>
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-lg text-navy">
                      {fmt(nextMock.lesson_date)}, {hhmm(nextMock.starts_at)}
                    </span>
                    <span className="rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ background: SAT_COLORS.mock }}>
                      {(() => {
                        const d = Math.round((Date.parse(`${nextMock.lesson_date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
                        return d === 0 ? "сегодня" : d === 1 ? "завтра" : `через ${d} ${ruDays(d)}`;
                      })()}
                    </span>
                  </p>
                  {nextMock.title ? <p className="mt-0.5 text-xs text-muted">{nextMock.title}</p> : null}
                </>
              ) : (
                <p className="mt-1 text-sm text-muted">Дата пока не назначена</p>
              )}
            </Link>
            <div className="rounded-2xl border border-gold/30 bg-gold/[0.06] px-4 py-3" aria-label="Следующий SAT">
              <p className="text-[11px] uppercase tracking-[0.12em] text-muted">Следующий SAT</p>
              {upcomingSat ? (
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <span className="text-lg text-navy">{fmt(course.sat_date)}</span>
                  <span className="rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold">
                    {left === 0 ? "сегодня" : `через ${left} ${ruDays(left as number)}`}
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted">Дата не назначена</p>
              )}
            </div>
          </div>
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
            <p className="text-[11px] uppercase tracking-[0.14em] text-muted">{last ? "Мои результаты" : "Цель"}</p>
            <button
              type="button"
              onClick={() => setStatsOpen((v) => !v)}
              aria-expanded={statsOpen}
              className="text-sm text-gold hover:underline"
            >
              {statsOpen ? "Свернуть статистику ▲" : "Вся статистика ▼"}
            </button>
          </div>
          {last && best ? (
            <>
              {/* лучший и последний — разные результаты: две половины; один и тот же — одна широкая карточка с обеими подписями */}
              {(() => {
                const prev = mockPoints.length > 1 ? mockPoints[mockPoints.length - 2] : null;
                const fromStart = first && mockPoints.length > 1 && best.total - first.total > 0 ? `+${best.total - first.total} с начала` : null;
                const delta = prev ? last.total - prev.total : null;
                const toPrev = delta === null ? null : delta ? `${delta > 0 ? "+" : ""}${delta} к прошлому` : "как в прошлый раз";
                const lastGood = !prev || last.total >= prev.total;
                if (best === last || (best.label === last.label && best.total === last.total)) {
                  return (
                    <div className="mt-2">
                      <ResultHalf
                        onOpen={openStats}
                        title="Лучший и последний"
                        point={last}
                        notes={[
                          { text: fromStart, good: true },
                          { text: toPrev, good: lastGood },
                        ]}
                        wide
                      />
                    </div>
                  );
                }
                return (
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <ResultHalf onOpen={openStats} title="Лучший" point={best} note={fromStart} good />
                    <ResultHalf onOpen={openStats} title="Последний" point={last} note={toPrev} good={lastGood} />
                  </div>
                );
              })()}
              <ScoreScale bestMock={best.total} bestOfficial={bestOfficial} target={target} />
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

        {/* официальный SAT сверху, под ним 2×2: посещаемость, домашки, практисы, награды */}
        <div className="flex flex-col border-t border-navy/10 lg:border-l lg:border-t-0">
          <div className={`relative flex flex-1 flex-col justify-center border-b border-navy/10 px-5 py-4 ${lastOfficial ? "transition hover:bg-gold/[0.06]" : ""}`} aria-label="Официальный SAT">
            {lastOfficial ? <button type="button" onClick={openStats} aria-label="Официальный SAT: открыть статистику" className="absolute inset-0 cursor-pointer" /> : null}
            <p className="text-[11px] uppercase tracking-[0.12em] text-muted">
              Официальный SAT{lastOfficial ? <Arrow /> : null}
            </p>
            {lastOfficial ? (
              <>
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <span className="text-3xl font-light leading-none tabular-nums text-navy">{lastOfficial.total}</span>
                  <span className="text-sm text-muted">из 1600 · {fmt(lastOfficial.exam_date)}</span>
                </p>
                <p className="mt-1.5 text-xs">
                  <span className="font-semibold" style={{ color: VERBAL }}>
                    Verbal
                  </span>{" "}
                  <span className="tabular-nums text-navy">{lastOfficial.verbal}</span>
                  <span className="text-muted"> · </span>
                  <span className="font-semibold" style={{ color: MATH }}>
                    Math
                  </span>{" "}
                  <span className="tabular-nums text-navy">{lastOfficial.math}</span>
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted">Ещё не сдавали</p>
            )}
          </div>
          <div className="grid grid-cols-2">
          {(
            [
              ["/dashboard/attendance", <Ring key="att" label="Посещаемость" pct={info?.attendance_pct ?? null} />],
              ["/dashboard/homework", <Ring key="hw" label="Домашки" pct={info?.homework_pct ?? null} />],
              ["/dashboard/tests", <Ring key="pr" label="Practice Tests" pct={practiceAvg} />],
              [
                "/dashboard/achievements",
                <Ring
                  key="ach"
                  label="Achievements"
                  pct={achievements.length ? Math.round((100 * earnedCount) / achievements.length) : null}
                  text={achievements.length ? `${earnedCount}/${achievements.length}` : "—"}
                  good
                />,
              ],
            ] as [string, ReactNode][]
          ).map(([href, ring], i) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center justify-center px-2 py-3 transition hover:bg-gold/[0.06] ${i % 2 === 0 ? "border-r border-navy/10" : ""} ${i < 2 ? "border-b border-navy/10" : ""}`}
            >
              {ring}
            </Link>
          ))}
          </div>
        </div>
      </section>

      {/* Вся статистика — во всю ширину под шапкой, колонки ниже не перестраиваются */}
      {statsOpen && results ? (
        <section id="sat-stats" className="sp-rise sp-glass scroll-mt-28 rounded-3xl border border-gold/50 px-5 py-5 sm:px-6" aria-label="Вся статистика">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-lg text-navy">Вся статистика</h3>
            <button type="button" onClick={() => setStatsOpen(false)} className="text-sm text-muted hover:text-navy">
              Закрыть
            </button>
          </div>
          <ScorePath points={points} target={target} />
          <StudentSatStats studentId={studentId} results={results} target={target} forStudent />
        </section>
      ) : null}

      {/* 2. Домашка · сильные стороны и точки роста — две равные карточки на всю ширину */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col rounded-3xl border border-gold/35 bg-gold/[0.05] px-5 py-4" aria-label="Домашнее задание">
          <CardHead title="Домашнее задание" href="/dashboard/homework" more="Вся домашка" />
          <SiteHomeworkRows items={openSiteHw.slice(0, HW_LIMIT)} compact />
          {openSiteHw.length < HW_LIMIT ? <HomeworkPreview lessons={homework} marks={marks} limit={HW_LIMIT - openSiteHw.length} titleOnly /> : null}
        </section>
        <FeedbackCard feedback={feedback} commentsCount={comments.length} />
      </div>

      {/* 3. Слева: тесты, что перерешать, динамика. Справа: расписание на 7 дней, награды */}
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-5">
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
            <CardHead title="Расписание" href="/dashboard/schedule" more="Всё расписание" />
            <div className="mt-1">
              <ScheduleLegend items={nearItems} />
            </div>
            <div className="mt-3">
              {nearItems.length ? (
                <ScheduleList items={nearItems} today={today} acked={acked} onAck={onAck} compact teachers={teachers} />
              ) : (
                <p className="text-sm text-muted">Ближайших занятий нет.</p>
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

/** «Мои сильные стороны» и «Мои точки роста» — до трёх пунктов от учителя Verbal и учителя Math */
function FeedbackCard({ feedback, commentsCount }: { feedback: SatFeedback[]; commentsCount: number }) {
  const rows = (key: "strengths" | "growth") =>
    (["verbal", "math"] as const).flatMap((subject) =>
      (feedback.find((f) => f.subject === subject)?.[key] ?? []).map((text, i) => ({ key: `${subject}-${i}`, subject, text })),
    );
  const block = (title: string, key: "strengths" | "growth", mark: string, markColor: string) => {
    const list = rows(key);
    return (
      <div>
        <h4 className="text-base font-semibold text-navy">{title}</h4>
        {list.length ? (
          <ul className="mt-1.5 space-y-1.5">
            {list.map((r) => (
              <li key={r.key} className="flex items-start gap-2 text-sm text-navy">
                <span aria-hidden="true" className="mt-0.5 shrink-0 font-semibold" style={{ color: markColor }}>
                  {mark}
                </span>
                <span className="min-w-0 flex-1 break-words">{r.text}</span>
                <span className="mt-0.5 shrink-0 text-[11px] font-semibold" style={{ color: r.subject === "math" ? MATH : VERBAL }}>
                  {r.subject === "math" ? "Math" : "Verbal"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-sm text-muted">Учителя заполнят после первых занятий.</p>
        )}
      </div>
    );
  };
  return (
    <section className="flex min-w-0 flex-col rounded-3xl border border-burgundy/20 bg-burgundy/[0.04] px-5 py-4" aria-label="Сильные стороны и точки роста">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {block("Мои сильные стороны", "strengths", "✓", "#2f9e5b")}
        {block("Мои точки роста", "growth", "↗", "#c0392b")}
      </div>
      {commentsCount ? (
        <Link href="/dashboard/comments" className="mt-auto pt-3 text-sm text-gold hover:underline">
          Все комментарии ({commentsCount}) →
        </Link>
      ) : null}
    </section>
  );
}

/** Раздел в цели: сейчас, полоска до 800, рост с начала и лучший результат. */
/** Половина карточки результатов: балл из 1600, какой мок, Verbal и Math этого мока. */
function ruDays(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "день";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "дня";
  return "дней";
}

function ResultHalf({
  title,
  point,
  note = null,
  good = true,
  notes,
  wide = false,
  onOpen,
}: {
  title: string;
  point: Point;
  note?: string | null;
  good?: boolean;
  notes?: { text: string | null; good: boolean }[];
  wide?: boolean;
  onOpen?: () => void;
}) {
  const pills = (notes ?? [{ text: note, good }]).filter((n): n is { text: string; good: boolean } => !!n.text);
  return (
    <div
      className={`relative rounded-2xl border border-navy/10 bg-white/70 px-4 py-3 transition hover:border-gold/60 ${wide ? "grid items-center gap-x-8 gap-y-4 py-6 sm:grid-cols-2" : ""}`}
      aria-label={`${title} результат`}
    >
      {onOpen ? <button type="button" onClick={onOpen} aria-label={`${title}: открыть статистику`} className="absolute inset-0 cursor-pointer rounded-2xl" /> : null}
      <div>
        <p className="text-[11px] uppercase tracking-[0.12em] text-muted">{title}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className={`${wide ? "text-6xl" : "text-4xl"} font-light leading-none tracking-tight tabular-nums text-navy`}>{point.total}</span>
          <span className="text-sm text-muted">из 1600</span>
        </p>
        <p className={`${wide ? "mt-2" : "mt-1"} flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted`}>
          <span className="truncate" title={point.label}>
            {point.official ? `официальный SAT · ${point.date ? new Date(`${point.date}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) : ""}` : point.label}
          </span>
          {pills.map((n) => (
            <span key={n.text} className={`rounded-full px-2 py-0.5 font-semibold ${n.good ? "bg-emerald-500/10 text-emerald-700" : "bg-burgundy/10 text-burgundy"}`}>
              {n.text}
            </span>
          ))}
        </p>
      </div>
      <div className={wide ? "space-y-5" : "mt-3 space-y-2"}>
        {(
          [
            ["Verbal", point.verbal, VERBAL],
            ["Math", point.math, MATH],
          ] as const
        ).map(([label, v, color]) => (
          <div key={label}>
            <p className="flex items-baseline justify-between text-xs">
              <span className="font-semibold" style={{ color }}>
                {label}
              </span>
              <span>
                <span className="text-base text-navy tabular-nums">{v || "—"}</span>
                <span className="text-muted"> / 800</span>
              </span>
            </p>
            <div className="mt-1 h-1.5 rounded-full bg-navy/10">
              <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, Math.round((100 * (v || 0)) / 800))}%`, background: color }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Знак «сюда можно нажать» — на телефоне нет наведения */
function Arrow() {
  return (
    <span aria-hidden="true" className="ml-1 text-gold">
      ›
    </span>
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
      <span className="block max-w-[9rem] leading-tight">
        {label}
        <Arrow />
      </span>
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
          {/* много моков на телефоне — график листается вбок, подписи не налезают */}
          <div className="-mx-1.5 overflow-x-auto px-1.5 pb-1 pt-8">
          <div style={{ minWidth: points.length * 42 }}>
          <div className="relative h-52">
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
            <div className="absolute inset-0 flex items-end gap-1.5 sm:gap-3">
              {points.map((p) => (
                <div
                  key={p.key}
                  className="flex h-full min-w-0 flex-1 flex-col justify-end"
                  title={`${p.official ? "Официальный SAT" : p.label}: Verbal ${p.verbal}, Math ${p.math}`}
                >
                  <p className="relative z-20 mx-auto mb-1 w-fit rounded bg-white px-0.5 text-center text-xs font-semibold leading-4 tabular-nums text-navy sm:text-sm">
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
          <div className="mt-2 flex gap-1.5 sm:gap-3">
            {points.map((p) => (
              <div key={p.key} className="min-w-0 flex-1 text-center">
                {(p.official ? ["SAT"] : p.label.split(" · ")).map((line, i) => (
                  <p key={i} title={p.official ? "Официальный SAT" : p.label} className={`truncate text-[11px] sm:text-sm ${p.official ? "font-semibold text-gold" : i ? "text-muted" : "text-navy"}`}>
                    {line}
                  </p>
                ))}
                {p.date ? <p className="text-[11px] text-muted sm:text-xs">{`${p.date.slice(8, 10)}.${p.date.slice(5, 7)}`}</p> : null}
              </div>
            ))}
          </div>
          </div>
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

