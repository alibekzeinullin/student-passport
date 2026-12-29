"use client";

import type { MockKind, PracticeRow } from "@/lib/results";
import { FeedbackEditor } from "@/components/sat/FeedbackEditor";
import { PreviewButton } from "@/components/PreviewButton";
import { PracticeEditDialog } from "@/components/sat/PracticeEditDialog";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { useAuth } from "@/context/AuthContext";
import { friendly, loadGroupsData, type GroupsData, type RosterRow } from "@/lib/groups";
import { fmtDay, isoDate, loadRosterStats, loadStudentOhNotes, type RosterStat, type StudentOhNote } from "@/lib/lessons";
import {
  addComment,
  createMock,
  deleteComment,
  deleteMock,
  updateMock,
  loadComments,
  loadResults,
  parsePaste,
  pctOf,
  saveMockResults,
  setTopicPracticeUrl,
  SECTION_LABELS,
  STATUS_LABELS,
  studentMocks,
  studentPractices,
  studentStatus,
  weakTopics,
  type CommentRow,
  type ResultsData,
  type Status,
} from "@/lib/results";
import { canManageSat, canOpenGroups } from "@/lib/staff";
import { OfficialSatResults } from "@/components/OfficialSatResults";
import { StudentDigestPanel } from "@/components/StudentDigestPanel";
import { familyDraft, lastFamilyFeedback, loadStudentDigest, type Digest } from "@/lib/student-digest";
import { useLive } from "@/lib/live";
import { useDraft } from "@/lib/draft";
import { AttendanceHwGrid } from "@/components/sat/AttendanceHwGrid";
import { StudentSatStats } from "@/components/sat/StudentSatStats";
import { SAT_COLORS } from "@/lib/sat-colors";
import { ageOf, loadStudentBasic, loadStudentsBasic, saveStudentBasic, saveStudentEntrance, telHref, waHref, type StudentBasic } from "@/lib/student-basic";

type Run = (fn: () => Promise<void>, done?: string) => Promise<boolean>;
type Tab = "overview" | "mocks";
type View = "mock" | "practice" | "partial" | "attendance";
/** выбор «Все группы» */
const ALL = "all";

/** Статус — точкой у имени ученика: только зона риска (красная), остальные без точки */
const STATUS_DOT: Record<Status, string> = {
  growing: "transparent",
  flat: "transparent",
  risk: "#c0392b",
  none: "transparent",
};

/** Мок: заголовок в две строки — «Mock 1» и «BB 11» */
function mockTitleParts(title: string): [string, string] {
  const i = title.indexOf("·");
  return i > 0 ? [title.slice(0, i).trim(), title.slice(i + 1).trim()] : [title.trim(), ""];
}

/** Динамика мока: к прошлому моку ученика ±20 — «как было» (синий), больше — рост (зелёный), меньше — спад (красный) */
const MOCK_FLAT = 20;
/** Мягкие плашки: светлая заливка и тёмный текст того же цвета */
type Tone = "up" | "down" | "flat" | "first" | "mid";
const TONE: Record<Tone, { bg: string; fg: string }> = {
  up: { bg: "#e3f3e8", fg: "#1f6b3a" },
  down: { bg: "#fbe6e4", fg: "#9b2c22" },
  flat: { bg: "#e6ecfb", fg: "#2f4aa8" },
  first: { bg: "#eef0f3", fg: "#4b5563" },
  mid: { bg: "#fbf0d9", fg: "#8a5a0b" },
};
function mockTone(delta: number | null): Tone {
  if (delta == null) return "first";
  return delta > MOCK_FLAT ? "up" : delta < -MOCK_FLAT ? "down" : "flat";
}
/** Практис: 75%+ — зелёный, 50–74% — жёлтый, ниже 50% — красный */
function practiceTone(p: number): Tone {
  return p >= 75 ? "up" : p >= 50 ? "mid" : "down";
}

function Chip({ tone, bold, title, children }: { tone: Tone; bold?: boolean; title?: string; children: React.ReactNode }) {
  const t = TONE[tone];
  return (
    <span
      title={title}
      className={`inline-block h-6 min-w-[3rem] rounded-md px-2 text-center text-sm leading-6 tabular-nums ${bold ? "font-semibold" : "font-medium"}`}
      style={{ background: t.bg, color: t.fg, boxShadow: bold ? `inset 0 0 0 1.5px ${t.fg}` : undefined }}
    >
      {children}
    </span>
  );
}

/** «10/12 · НИШ IB»; пустое и «?» не показываем */
function classSchool(r: { class_name: string; school: string }): string {
  return [r.class_name, r.school].map((x) => (x ?? "").trim()).filter((x) => x && x !== "?").join(" · ");
}

function toInt(v: string): number | null {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

export default function ResultsPage() {
  return (
    <Suspense fallback={null}>
      <Results />
    </Suspense>
  );
}

function Results() {
  const { user } = useAuth();
  // ссылка из «Требует внимания»: сразу нужная группа и карточка ученика
  const query = useSearchParams();
  const manager = canManageSat(user);
  const today = isoDate(new Date());
  const [tab, setTab] = useDraft<Tab>("results:tab", "overview", query.get("group") ? "overview" : undefined);
  const [groupsData, setGroupsData] = useState<GroupsData | null>(null);
  const [results, setResults] = useState<ResultsData | null>(null);
  const [stats, setStats] = useState<Map<string, RosterStat>>(() => new Map());
  const [groupChoice, setGroupChoice] = useDraft<string | null>("results:group", null, query.get("group") ?? undefined);
  const [openStudent, setOpenStudent] = useDraft<string | null>("results:student", null, query.get("group") ? query.get("student") : undefined);
  const [view, setView] = useDraft<View>("results:view", "mock", query.get("view") === "attendance" ? "attendance" : query.get("group") ? "mock" : undefined);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [g, r, s] = await Promise.all([loadGroupsData(), loadResults(), loadRosterStats()]);
      setGroupsData(g);
      setResults(r);
      setStats(s);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  // новые результаты тестов, практисов и моков приходят сами
  useLive(["practices", "practice_results", "mocks", "mock_results", "lesson_marks"], () => void load(), { debounceMs: 2000 });

  const run: Run = useCallback(
    async (fn, done) => {
      setError("");
      setNotice("");
      try {
        await fn();
        if (done) setNotice(done);
        await load();
        return true;
      } catch (err) {
        setError(friendly((err as Error).message));
        return false;
      }
    },
    [load],
  );

  const userId = user?.id ?? "";
  const myGroupIds = useMemo(
    () => new Set((groupsData?.staffLinks ?? []).filter((l) => l.user_id === userId && (!l.ends_on || l.ends_on >= today)).map((l) => l.group_id)),
    [groupsData, userId, today],
  );
  const activeGroups = (groupsData?.groups ?? []).filter((g) => !g.archived);
  const sortedGroups = [...activeGroups].sort((a, b) => Number(myGroupIds.has(b.id)) - Number(myGroupIds.has(a.id)) || a.name.localeCompare(b.name, "ru"));
  const allGroups = groupChoice === ALL;
  const groupId = groupChoice && activeGroups.some((g) => g.id === groupChoice) ? groupChoice : (sortedGroups[0]?.id ?? "");
  const canEditGroup = (id: string | null) => manager || (id !== null && myGroupIds.has(id));

  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Результаты</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Прогресс каждого ученика относительно его собственной цели. Ученик видит только своё место в группе по последнему моку — без чужих имён и баллов.
          </p>
        </div>

        <div role="tablist" className="flex w-fit gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1">
          {(
            [
              ["overview", "Смотреть"],
              ["mocks", "Внести"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-sm transition ${tab === id ? "bg-gold font-semibold text-gold-ink" : "text-muted hover:text-navy"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {error ? <div className="rounded-2xl border border-burgundy/30 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</div> : null}
        {notice ? <div className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold">{notice}</div> : null}

        {!groupsData || !results ? (
          !error ? <p className="text-muted">Загрузка…</p> : null
        ) : activeGroups.length === 0 ? (
          <div className="sp-glass rounded-3xl border px-5 py-8 text-center text-sm text-muted">Групп пока нет — создайте их на странице «SAT · группы».</div>
        ) : (
          <>
            {tab !== "mocks" ? (
              <div id="res-group" role="group" aria-label="Группа" className="flex flex-wrap gap-2">
                {[...sortedGroups.map((g) => ({ id: g.id, name: g.name })), ...(sortedGroups.length > 1 ? [{ id: ALL, name: "Все группы" }] : [])].map((g) => {
                  const on = allGroups ? g.id === ALL : g.id === groupId;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      data-group={g.id}
                      aria-pressed={on}
                      onClick={() => {
                        setGroupChoice(g.id);
                        setOpenStudent(null);
                      }}
                      className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${on ? "border-navy bg-navy text-white" : "border-navy/15 bg-[var(--card)] text-navy hover:border-navy/40"}`}
                    >
                      {g.name}
                      {myGroupIds.has(g.id) ? <span className="ml-1.5 text-xs font-normal opacity-70">моя</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {tab === "overview" ? (
              <>
                {allGroups ? <ViewTabs view={view} setView={setView} partial={results.mocks.some((m) => m.kind === "partial")} /> : null}
                {(allGroups ? sortedGroups : sortedGroups.filter((g) => g.id === groupId)).map((g) => (
                  <Overview
                    key={g.id}
                    groupId={g.id}
                    stacked={allGroups}
                    view={view}
                    setView={setView}
                    openStudent={openStudent}
                    setOpenStudent={setOpenStudent}
                    groupsData={groupsData}
                    results={results}
                    stats={stats}
                    run={run}
                    canEdit={canEditGroup(g.id)}
                    manager={manager}
                    today={today}
                  />
                ))}
                {manager ? <TopicLinks results={results} run={run} /> : null}
              </>
            ) : (
              <Mocks groupsData={groupsData} results={results} manager={manager} canEditGroup={canEditGroup} run={run} today={today} />
            )}
          </>
        )}
      </div>
    </RequireAuth>
  );
}

// ---------------- Ссылки «Практис по теме» ----------------

/** Руководитель SAT задаёт ссылку на материалы по каждой теме — у ученика это кнопка в «Что перерешать». */
function TopicLinks({ results, run }: { results: ResultsData; run: Run }) {
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const withLinks = results.topics.filter((t) => t.practice_url).length;
  return (
    <section className="sp-glass mt-6 rounded-3xl border px-5 py-4 sm:px-6">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 text-left">
        <span>
          <span className="block text-navy">Ссылки «Практис по теме»</span>
          <span className="block text-xs text-muted">
            Ученик видит кнопку у темы в «Что перерешать». Заполнено: {withLinks} из {results.topics.length}
          </span>
        </span>
        <span aria-hidden className={`text-[10px] text-muted ${open ? "rotate-180" : ""}`}>
          ▼
        </span>
      </button>
      {open ? (
        <ul className="mt-4 space-y-2">
          {results.topics.map((t) => {
            const value = drafts[t.id] ?? t.practice_url ?? "";
            const changed = value.trim() !== (t.practice_url ?? "");
            return (
              <li key={t.id} className="grid items-center gap-2 sm:grid-cols-[5rem_minmax(0,16rem)_minmax(0,1fr)_auto]">
                <span className="text-xs font-semibold text-muted">{SECTION_LABELS[t.section]}</span>
                <span className="truncate text-sm text-navy">{t.name}</span>
                <Input value={value} onChange={(e) => setDrafts((d) => ({ ...d, [t.id]: e.target.value }))} placeholder="https://drive.google.com/…" aria-label={`Ссылка: ${t.name}`} />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!changed}
                  onClick={() => void run(() => setTopicPracticeUrl(t.id, value), `Ссылка сохранена: ${t.name}`)}
                >
                  Сохранить
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

// ---------------- Таблица группы ----------------

function ViewTabs({ view, setView, partial, counts }: { view: View; setView: (v: View) => void; partial: boolean; counts?: Partial<Record<View, number>> }) {
  return (
    <div role="tablist" aria-label="Вид результатов" className="flex flex-wrap gap-2">
      {(
        [
          ["mock", "Mock Tests", SAT_COLORS.mock],
          ["practice", "Practice Tests", SAT_COLORS.practice],
          ["partial", "Partial Mock Tests", SAT_COLORS.partial],
          ["attendance", "Attendance & HW", "#1f3a5f"],
        ] as const
      )
        // Partial Mock Tests — только у потока, где они уже есть (у остальных откроются позже)
        .filter(([id]) => id !== "partial" || partial)
        .map(([id, label, color]) => {
          const active = view === id;
          const n = counts?.[id];
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setView(id)}
              className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition"
              style={active ? { background: color, borderColor: color, color: "#ffffff" } : { borderColor: `${color}66`, color }}
            >
              {label}
              {n !== undefined ? (
                <span
                  className="rounded-full px-2 text-xs tabular-nums"
                  style={active ? { background: "rgba(255,255,255,0.25)", color: "#ffffff" } : { background: `${color}1a`, color }}
                >
                  {n}
                </span>
              ) : null}
            </button>
          );
        })}
    </div>
  );
}

/** Дата мока в шапке таблицы; нет даты — руководитель ставит её тут же. */
function MockDate({ mock, manager, run }: { mock: ResultsData["mocks"][number]; manager: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    const save = (v: string) => {
      setEditing(false);
      if (v && v !== mock.mock_date) void run(() => updateMock(mock.id, { mock_date: v }), `${mock.title}: дата сохранена`);
    };
    return (
      <input
        type="date"
        autoFocus
        defaultValue={mock.mock_date ?? ""}
        aria-label={`Дата: ${mock.title}`}
        className="mt-0.5 w-[8.5rem] rounded-md border border-navy/25 bg-white px-1 text-[11px] text-navy"
        onBlur={(e) => save(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save(e.currentTarget.value);
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  const cls = "block whitespace-nowrap text-[11px] normal-case tracking-normal";
  if (!manager) return <span className={`${cls} text-muted`}>{mock.mock_date ? shortDay(mock.mock_date) : "без даты"}</span>;
  return (
    <button type="button" onClick={() => setEditing(true)} title="Поставить или изменить дату" className={`${cls} mx-auto hover:underline ${mock.mock_date ? "text-muted" : "font-semibold text-burgundy"}`}>
      {mock.mock_date ? shortDay(mock.mock_date) : "+ дата"}
    </button>
  );
}

function shortDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
}

function Overview({
  groupId,
  stacked,
  view: viewChoice,
  setView,
  openStudent,
  setOpenStudent,
  groupsData,
  results,
  stats,
  run,
  canEdit,
  manager,
  today,
}: {
  groupId: string;
  /** одна из нескольких таблиц на странице («Все группы») — с названием группы, вкладки общие сверху */
  stacked: boolean;
  view: View;
  setView: (v: View) => void;
  openStudent: string | null;
  setOpenStudent: (id: string | null) => void;
  manager: boolean;
  groupsData: GroupsData;
  results: ResultsData;
  stats: Map<string, RosterStat>;
  run: Run;
  canEdit: boolean;
  today: string;
}) {
  const [allPractices, setAllPractices] = useState(false);
  // таблица по видам: полные моки / практисы / частичные моки
  const [contacts, setContacts] = useState(false);
  const group = groupsData.groups.find((g) => g.id === groupId);
  const roster = groupsData.roster.filter((r) => r.group_id === groupId);
  const allStreamMocks = results.mocks.filter((m) => m.stream_id === group?.stream_id);
  const fullMocks = allStreamMocks.filter((m) => (m.kind ?? "full") === "full");
  // от старых к новым — балл сравниваем с прошлым частичным моком
  const partialMocks = allStreamMocks.filter((m) => m.kind === "partial").sort((a, b) => (a.mock_date ?? "9999").localeCompare(b.mock_date ?? "9999"));
  // у группы без частичных моков вкладки Partial нет — показываем Mock Tests
  const view = viewChoice === "partial" && !partialMocks.length && !stacked ? "mock" : viewChoice;
  const streamMocks = view === "mock" ? fullMocks : [];
  const shownPartials = view === "partial" ? partialMocks : [];
  // Практисы группы — сами приходят из тестов на сайте; по теме, от старых к новым
  const everyPractice = results.practices.filter((p) => p.group_id === groupId).sort((a, b) => a.practice_date.localeCompare(b.practice_date));
  // в таблице — последние 5 практисов (остальные по кнопке); средний считается по всем
  const groupPractices = view !== "practice" ? [] : allPractices ? everyPractice : everyPractice.slice(-10);
  const hiddenPractices = view === "practice" ? everyPractice.length - groupPractices.length : 0;
  // Средний результат группы по каждому моку и каждому практису (практис — первая попытка)
  const groupIds = new Set(roster.map((r) => r.student_id));
  const mockGroupAvg = (mockId: string): number | null => {
    const ts = results.mockResults.filter((x) => x.mock_id === mockId && groupIds.has(x.student_id) && (x.total ?? 0) > 0).map((x) => x.total as number);
    return ts.length ? Math.round(ts.reduce((a, b) => a + b, 0) / ts.length) : null;
  };
  /** частичный мок: сумма, если сданы обе части, иначе — сданная часть */
  const partialScore = (r: { verbal: number | null; math: number | null } | undefined): number | null =>
    !r ? null : r.verbal !== null && r.math !== null ? r.verbal + r.math : (r.verbal ?? r.math);
  /** частичный мок к прошлому, где был тот же предмет; best — лучший балл ученика по предмету */
  const partialProgress = (sid: string, mockId: string, s: "verbal" | "math"): { delta: number | null; best: boolean } => {
    const line = partialMocks
      .map((m) => ({ id: m.id, v: results.mockResults.find((x) => x.mock_id === m.id && x.student_id === sid)?.[s] ?? null }))
      .filter((x): x is { id: string; v: number } => x.v !== null);
    const i = line.findIndex((x) => x.id === mockId);
    if (i < 0) return { delta: null, best: false };
    return { delta: i > 0 ? line[i].v - line[i - 1].v : null, best: line.length > 1 && line[i].v === Math.max(...line.map((x) => x.v)) };
  };
  const partialGroupAvg = (mockId: string, s: "verbal" | "math"): number | null => {
    const ts = results.mockResults
      .filter((x) => x.mock_id === mockId && groupIds.has(x.student_id))
      .map((x) => x[s])
      .filter((x): x is number => x !== null);
    return ts.length ? Math.round(ts.reduce((a, b) => a + b, 0) / ts.length) : null;
  };
  const practiceGroupAvg = (practiceId: string, max: number): number | null => {
    const firsts = new Map<string, { attempt: number; correct: number }>();
    results.practiceResults
      .filter((r) => r.practice_id === practiceId && groupIds.has(r.student_id))
      .forEach((r) => {
        const cur = firsts.get(r.student_id);
        if (!cur || r.attempt < cur.attempt) firsts.set(r.student_id, r);
      });
    const pcts = [...firsts.values()].map((r) => pctOf(r.correct, max));
    return pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  };
  const topicName = (id: string | null, title: string) => (id ? (results.topics.find((t) => t.id === id)?.name ?? title) : title || "Практис");
  const practiceName = (p: PracticeRow) => (p.title_locked ? p.title : topicName(p.topic_id, p.title));
  const [editPractice, setEditPractice] = useState<PracticeRow | null>(null);
  const topicSection = (id: string | null) => (id ? (results.topics.find((t) => t.id === id)?.section ?? null) : null);
  const open = roster.find((r) => r.student_id === openStudent) ?? null;
  // ДЗ и посещаемость: ниже 90% — ярко красной плашкой (проседает), 100% — зелёным
  // официальный SAT: лучший результат ученика
  const officialOf = (sid: string) => results.official.filter((o) => o.student_id === sid);
  const bestOfficial = (sid: string): number | null => {
    const xs = officialOf(sid).map((o) => o.total);
    return xs.length ? Math.max(...xs) : null;
  };
  const avgOf = (xs: (number | null | undefined)[]): number | null => {
    const ok = xs.filter((x): x is number => typeof x === "number");
    return ok.length ? Math.round(ok.reduce((a, b) => a + b, 0) / ok.length) : null;
  };
  const avgHwV = avgOf(roster.map((r) => stats.get(r.student_id)?.homework_verbal_pct));
  const avgHwM = avgOf(roster.map((r) => stats.get(r.student_id)?.homework_math_pct));
  const avgAtt = avgOf(roster.map((r) => stats.get(r.student_id)?.attendance_pct));
  const avgSat = avgOf(roster.map((r) => bestOfficial(r.student_id)));
  const avgAim = avgOf(roster.map((r) => r.target_score));
  // нажатие на процент — таблица «Attendance & HW» по дням
  const pctBadge = (v: number | null | undefined) => (
    <button
      type="button"
      title="Открыть по дням"
      aria-label={`${v == null ? "нет данных" : `${v}%`} — открыть Attendance & HW по дням`}
      className="rounded-md hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        setView("attendance");
      }}
    >
      {pctValue(v)}
    </button>
  );
  const pctValue = (v: number | null | undefined) =>
    v == null ? <span className="text-muted">—</span> : v < 90 ? <Chip tone="down">{v}%</Chip> : <span className="text-sm tabular-nums text-navy">{v}%</span>;

  const heading = stacked ? <h3 className="text-xl text-navy">{group?.name}</h3> : null;
  if (roster.length === 0)
    return (
      <div className="space-y-2">
        {heading}
        <p className="text-sm text-muted">В группе пока нет учеников.</p>
      </div>
    );

  const practiceCell = (practiceId: string, max: number, sid: string) => {
    const rs = results.practiceResults.filter((r) => r.practice_id === practiceId && r.student_id === sid).sort((a, b) => a.attempt - b.attempt);
    if (!rs.length) return <span className="text-muted">—</span>;
    const firstPct = pctOf(rs[0].correct, max);
    return (
      <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap">
        <Chip tone={practiceTone(firstPct)} title={`${rs[0].correct} из ${max}`}>
          {firstPct}%
        </Chip>
      </span>
    );
  };

  return (
    <>
      <div className={`flex flex-wrap items-center gap-3 ${stacked ? "justify-between pt-2" : "justify-end"}`}>
        {heading}
        <button
          type="button"
          onClick={() => setContacts((v) => !v)}
          aria-expanded={contacts}
          className="rounded-full border border-navy/15 px-4 py-1.5 text-sm text-navy hover:border-gold"
        >
          {contacts ? "Скрыть контакты" : "Контакты учеников и родителей"}
        </button>
      </div>
      {contacts ? <GroupContacts roster={roster} onClose={() => setContacts(false)} /> : null}
      {stacked ? null : (
        <ViewTabs view={view} setView={setView} partial={partialMocks.length > 0} counts={{ mock: fullMocks.length, practice: everyPractice.length, partial: partialMocks.length }} />
      )}
      {view === "attendance" ? (
        <AttendanceHwGrid groupId={groupId} roster={roster} today={today} />
      ) : null}
      {view === "attendance" ? null : (<>
      {(view === "mock" && !fullMocks.length) || (view === "practice" && !everyPractice.length) || (view === "partial" && !partialMocks.length) ? (
        <p className="text-sm text-muted">
          {view === "mock"
            ? "Полных моков у потока пока нет."
            : view === "practice"
              ? "Практисов у группы пока нет — они появятся, когда ученики решат практис на сайте."
              : "Частичных моков пока нет. Добавьте во вкладке «Внести»: «+ Мок» → вид «Partial mock»."}
        </p>
      ) : null}
      <div className="sp-glass overflow-x-auto rounded-3xl border pb-3">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.1em] text-muted">
              {/* ширины ученика, ДЗ и посещений одинаковые на всех вкладках — колонки не прыгают */}
              <th rowSpan={2} className="sticky left-0 z-10 w-24 min-w-[6rem] bg-[var(--card)] px-2 py-2 align-bottom sm:w-60 sm:min-w-[15rem] sm:px-4 font-normal">
                Student
              </th>
              <th rowSpan={2} className="w-14 min-w-[3.5rem] px-1 py-2 text-center align-bottom font-bold sm:w-20 sm:min-w-[5rem] sm:px-2" style={{ color: SAT_COLORS.verbal }} title="Домашка по Verbal: процент сделанной">
                HW Verbal
              </th>
              <th rowSpan={2} className="w-14 min-w-[3.5rem] px-1 py-2 text-center align-bottom font-bold sm:w-20 sm:min-w-[5rem] sm:px-2" style={{ color: SAT_COLORS.math }} title="Домашка по Math: процент сделанной">
                HW Math
              </th>
              <th rowSpan={2} className="w-16 min-w-[4rem] px-1 py-2 text-center align-bottom text-[10px] font-bold normal-case tracking-normal text-navy sm:w-28 sm:min-w-[7rem] sm:px-3 sm:text-xs sm:uppercase sm:tracking-[0.1em]" title="Посещаемость">
                Attendance
              </th>
              {streamMocks.length ? (
                <th colSpan={streamMocks.length} className="border-b border-white/[0.07] px-3 pt-2 pb-1 text-center font-semibold" style={{ color: SAT_COLORS.mock }}>
                  Mock Tests
                </th>
              ) : null}
              {shownPartials.length ? (
                <th colSpan={shownPartials.length} className="border-b border-white/[0.07] px-3 pt-2 pb-1 text-center font-semibold" style={{ color: SAT_COLORS.partial }}>
                  Partial Mock Tests
                </th>
              ) : null}
              {view === "mock" ? (
                <>
                  <th rowSpan={2} className="px-3 py-2 text-center align-bottom font-bold text-navy" title="Официальный SAT: лучший результат">
                    SAT
                  </th>
                  <th rowSpan={2} className="px-3 py-2 text-center align-bottom font-bold" style={{ color: "#7a5c1e" }} title="Цель ученика">
                    AIM
                  </th>
                </>
              ) : null}
              {groupPractices.length ? (
                <th colSpan={groupPractices.length} className="border-b border-white/[0.07] px-3 pt-2 pb-1 text-center font-semibold" style={{ color: SAT_COLORS.practice }}>
                  {allPractices ? "Все практисы" : "Последние практисы"}
                  {everyPractice.length > 10 ? (
                    <button type="button" onClick={() => setAllPractices((v) => !v)} className="ml-2 font-normal normal-case tracking-normal text-gold hover:underline">
                      {allPractices ? "только последние 10" : `показать все (${everyPractice.length})`}
                    </button>
                  ) : null}
                </th>
              ) : null}
            </tr>
            <tr className="border-b border-white/[0.07] text-left text-[11px] text-muted">
              {streamMocks.map((m) => {
                const [main, sub] = mockTitleParts(m.title);
                return (
                  <th key={m.id} className="min-w-[4.5rem] max-w-[8rem] px-3 pb-2 text-center align-bottom font-normal" title={`${m.title}${m.mock_date ? ` · ${fmtDay(m.mock_date)}` : ""}`}>
                    <span className="line-clamp-2 block text-xs font-semibold normal-case tracking-normal text-navy">{main}</span>
                    {sub ? <span className="block whitespace-nowrap text-[11px] normal-case tracking-normal text-muted">{sub}</span> : null}
                    <MockDate mock={m} manager={manager} run={run} />
                  </th>
                );
              })}
              {shownPartials.map((m) => {
                const [main, sub] = mockTitleParts(m.title);
                return (
                  <th key={m.id} className="min-w-[4.5rem] max-w-[8rem] px-3 pb-2 text-center align-bottom font-normal" title={`${m.title}${m.mock_date ? ` · ${fmtDay(m.mock_date)}` : ""}`}>
                    <span className="line-clamp-2 block text-xs font-semibold normal-case tracking-normal text-navy">{main}</span>
                    {sub ? <span className="block whitespace-nowrap text-[11px] normal-case tracking-normal text-muted">{sub}</span> : null}
                    <MockDate mock={m} manager={manager} run={run} />
                  </th>
                );
              })}
              {groupPractices.map((p) => {
                const sec = topicSection(p.topic_id) ?? p.section ?? null;
                return (
                  <th key={p.id} className="max-w-[9rem] px-2 pb-2 text-center align-bottom font-normal" title={`${practiceName(p)} · ${fmtDay(p.practice_date)} · задач: ${p.max_score}`}>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => setEditPractice(p)}
                        aria-label={`Изменить практис ${practiceName(p)}`}
                        className="group w-full rounded-lg px-1 py-0.5 hover:bg-gold/10"
                      >
                        <span className="line-clamp-2" style={{ color: sec ? SAT_COLORS[sec] : undefined }}>
                          {practiceName(p)}
                        </span>
                        <span className="block text-[10px]">
                          {fmtDay(p.practice_date)} <span className="opacity-0 transition group-hover:opacity-100" aria-hidden="true">✎</span>
                        </span>
                      </button>
                    ) : (
                      <>
                        <span className="line-clamp-2" style={{ color: sec ? SAT_COLORS[sec] : undefined }}>
                          {practiceName(p)}
                        </span>
                        <span className="block text-[10px]">{fmtDay(p.practice_date)}</span>
                      </>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {roster.map((r) => {
              const mocks = studentMocks(r.student_id, results);
              const totals = mocks.map((m) => m.result.total as number);
              const st = stats.get(r.student_id);
              const status = studentStatus(totals, st?.attendance_pct ?? null, st?.homework_pct ?? null);
              const best = totals.length ? Math.max(...totals) : null;
              const isOpen = openStudent === r.student_id;
              return (
                <tr
                  key={r.student_id}
                  onClick={() => setOpenStudent(isOpen ? null : r.student_id)}
                  className={`cursor-pointer border-b border-white/[0.04] align-top leading-6 transition last:border-b-0 hover:bg-white/[0.03] ${isOpen ? "bg-gold/[0.06]" : ""}`}
                >
                  <td className="sticky left-0 z-10 border-r border-navy/10 bg-[var(--card)] px-2 py-2 sm:border-r-0 sm:px-4 sm:py-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenStudent(isOpen ? null : r.student_id);
                      }}
                      className="inline-flex items-baseline gap-1.5 text-left text-xs leading-4 text-navy hover:underline sm:items-center sm:gap-2 sm:text-sm sm:leading-6"
                      data-status={status}
                      title={status !== "none" ? `Статус: ${STATUS_LABELS[status]}` : undefined}
                    >
                      <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_DOT[status] }} />
                      {r.full_name}
                    </button>
                    {classSchool(r) ? <span className="hidden pl-4 text-xs leading-4 text-muted sm:block">{classSchool(r)}</span> : null}
                  </td>
                  <td className="px-2 py-2.5 text-center">{pctBadge(st?.homework_verbal_pct)}</td>
                  <td className="px-2 py-2.5 text-center">{pctBadge(st?.homework_math_pct)}</td>
                  <td className="px-3 py-2.5 text-center">{pctBadge(st?.attendance_pct)}</td>
                  {streamMocks.map((m) => {
                    const i = mocks.findIndex((x) => x.mock.id === m.id);
                    if (i < 0) {
                      return (
                        <td key={m.id} className="px-3 py-2.5 text-center text-muted">
                          —
                        </td>
                      );
                    }
                    const total = totals[i];
                    const delta = i > 0 ? total - totals[i - 1] : null;
                    return (
                      <td key={m.id} className="px-3 py-2.5 text-center">
                        <Chip
                          tone={mockTone(delta)}
                          bold={total === best && totals.length > 1}
                          title={`${i > 0 ? `К прошлому моку: ${delta! > 0 ? "+" : ""}${delta}` : "Первый мок"}${total === best && totals.length > 1 ? " · лучший результат" : ""}`}
                        >
                          {total}
                        </Chip>
                        <span className="block text-[11px] font-medium leading-4 tabular-nums" style={{ color: delta == null ? "transparent" : TONE[mockTone(delta)].fg }}>
                          {delta == null ? "·" : `${delta > 0 ? "+" : delta < 0 ? "−" : "±"}${Math.abs(delta)}`}
                        </span>
                      </td>
                    );
                  })}
                  {shownPartials.map((m) => {
                    const pr = results.mockResults.find((x) => x.mock_id === m.id && x.student_id === r.student_id);
                    const sc = partialScore(pr);
                    if (sc === null || !pr) {
                      return (
                        <td key={m.id} className="px-3 py-2.5 text-center text-muted">
                          —
                        </td>
                      );
                    }
                    return (
                      <td key={m.id} className="px-3 py-2.5 text-center">
                        <span className="inline-flex gap-3">
                          {(["verbal", "math"] as const)
                            .filter((s) => pr[s] !== null)
                            .map((s) => {
                              const { delta, best } = partialProgress(r.student_id, m.id, s);
                              return (
                                <span key={s} className="inline-block" data-partial={s}>
                                  <Chip
                                    tone={mockTone(delta)}
                                    bold={best}
                                    title={`${SECTION_LABELS[s]}: ${delta === null ? "первый частичный мок" : `к прошлому: ${delta > 0 ? "+" : ""}${delta}`}${best ? " · лучший результат" : ""}`}
                                  >
                                    {pr[s]}
                                  </Chip>
                                  <span className="block whitespace-nowrap text-[11px] font-medium leading-4 tabular-nums">
                                    <span className="font-normal text-muted">{SECTION_LABELS[s]}</span>
                                    {delta === null ? null : (
                                      <span className="ml-1" style={{ color: TONE[mockTone(delta)].fg }}>
                                        {delta > 0 ? "+" : delta < 0 ? "−" : "±"}
                                        {Math.abs(delta)}
                                      </span>
                                    )}
                                  </span>
                                </span>
                              );
                            })}
                        </span>
                      </td>
                    );
                  })}
                  {view === "mock" ? (
                    <>
                    <td className="px-3 py-2.5 text-center">
                      {(() => {
                        const offs = officialOf(r.student_id);
                        const b = bestOfficial(r.student_id);
                        if (b === null) return <span className="text-muted">—</span>;
                        const top = offs.find((o) => o.total === b)!;
                        return (
                          <>
                          <span
                            className="inline-block rounded-md border border-navy/25 px-1.5 text-sm font-semibold leading-6 tabular-nums text-navy"
                            title={offs.map((o) => `${fmtDay(o.exam_date)}: ${o.total} (Verbal ${o.verbal}, Math ${o.math})`).join("\n")}
                          >
                            {b}
                            {offs.length > 1 ? <span className="ml-1 text-[10px] font-normal text-muted">×{offs.length}</span> : null}
                          </span>
                          <span className="block whitespace-nowrap text-[11px] leading-4 text-muted">{shortDay(top.exam_date)}</span>
                          </>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenStudent(r.student_id);
                        }}
                        title="Вся статистика ученика"
                        className={`inline-block h-6 min-w-[3.5rem] rounded-md px-1.5 text-sm font-bold leading-6 tabular-nums hover:underline ${r.target_score ? "bg-[#cbb073]/30 ring-1 ring-[#b8954a]/60" : ""}`}
                        style={{ color: r.target_score ? "#6b4e14" : "#9ca3af" }}
                      >
                        {r.target_score ?? "—"}
                      </button>
                      {r.sat_date ? (
                        <span className="block whitespace-nowrap text-[11px] leading-4 text-muted" title="Дата, на которую ученик идёт сдавать SAT">
                          SAT {shortDay(r.sat_date)}
                        </span>
                      ) : null}
                    </td>
                    </>
                  ) : null}
                  {groupPractices.map((p) => (
                    <td key={p.id} className="px-2 py-2.5 text-center">
                      {practiceCell(p.id, p.max_score, r.student_id)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gold/30 text-navy">
              <th scope="row" className="sticky left-0 z-10 border-r border-navy/10 bg-[var(--card)] px-2 py-2.5 text-left text-[10px] font-semibold uppercase leading-4 text-muted sm:border-r-0 sm:px-4 sm:text-xs sm:tracking-[0.1em]">
                Среднее<span className="hidden sm:inline"> по группе</span>
              </th>
              {[avgHwV, avgHwM].map((a, i) => (
                <td key={i} className="px-2 py-2.5 text-center font-semibold tabular-nums">
                  {a === null ? <span className="font-normal text-muted">—</span> : `${a}%`}
                </td>
              ))}
              <td className="px-3 py-2.5 text-center font-semibold tabular-nums">{avgAtt === null ? <span className="font-normal text-muted">—</span> : `${avgAtt}%`}</td>
              {streamMocks.map((m) => (
                <td key={m.id} className="px-3 py-2.5 text-center font-semibold tabular-nums">
                  {mockGroupAvg(m.id) ?? <span className="font-normal text-muted">—</span>}
                </td>
              ))}
              {shownPartials.map((m) => (
                <td key={m.id} className="px-3 py-2.5 text-center font-semibold tabular-nums">
                  <span className="inline-flex gap-6">
                    {(["verbal", "math"] as const)
                      .map((sec) => partialGroupAvg(m.id, sec))
                      .filter((x) => x !== null)
                      .map((x, i) => (
                        <span key={i}>{x}</span>
                      ))}
                  </span>
                </td>
              ))}
              {view === "mock" ? (
                <>
                  <td className="px-3 py-2.5 text-center font-semibold tabular-nums">{avgSat ?? <span className="font-normal text-muted">—</span>}</td>
                  <td className="px-3 py-2.5 text-center font-bold tabular-nums" style={{ color: "#6b4e14" }}>
                    {avgAim ?? <span className="font-normal text-muted">—</span>}
                  </td>
                </>
              ) : null}
              {groupPractices.map((p) => {
                const a = practiceGroupAvg(p.id, p.max_score);
                return (
                  <td key={p.id} className="px-2 py-2.5 text-center">
                    {a === null ? <span className="text-muted">—</span> : <Chip tone={practiceTone(a)}>{a}%</Chip>}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      {stacked ? null : (
      <p className="text-xs text-muted">
        Практисы попадают в таблицу сами, когда ученики решают практис на сайте. Видны последние 10{hiddenPractices > 0 ? `, ещё ${hiddenPractices} — по кнопке «показать все»` : ""};
        в последней строке — средний результат группы: HW Verbal, HW Math, Attendance, каждый мок и практис (практис — по первой попытке), лучший официальный SAT и цель (AIM). Моки: зелёный — выше прошлого мока ученика больше чем на 20, красный — ниже больше чем на 20, синий — примерно так же (±20), серый — первый мок;
        под плашкой — разница, с обводкой — лучший мок ученика. Partial — так же, но по каждому предмету отдельно: Verbal с прошлым Verbal, Math с прошлым Math. Практисы: 75%+ — зелёный, 50–74% — жёлтый, ниже 50% — красный.
        Красная точка у имени — зона риска (посещаемость ниже 75%, ДЗ в среднем ниже 60% или балл упал). HW и Attendance ниже 90% — красной плашкой. SAT — лучший официальный результат и дата экзамена (наведите — все даты). Под AIM — когда ученик сдаёт SAT. Нажмите на ученика — вся информация.
      </p>
      )}
      {open ? (
        <StudentPanel
          key={open.student_id}
          student={open}
          results={results}
          run={run}
          canEdit={canEdit}
          today={today}
          onClose={() => setOpenStudent(null)}
        />
      ) : null}
      {editPractice ? (
        <PracticeEditDialog
          practice={editPractice}
          shownName={practiceName(editPractice)}
          topics={results.topics}
          onClose={() => setEditPractice(null)}
          onSaved={() => void run(async () => {}, "Практис сохранён")}
        />
      ) : null}
      </>)}
    </>
  );
}

function StudentPanel({
  student,
  results,
  run,
  canEdit,
  today,
  onClose,
}: {
  student: RosterRow;
  results: ResultsData;
  run: Run;
  canEdit: boolean;
  today: string;
  onClose: () => void;
}) {
  const [extra, setExtra] = useState<"official" | "entrance" | null>(null);
  const [allOh, setAllOh] = useState(false);
  const [basic, setBasic] = useState<StudentBasic | null>(null);
  const [basicRev, setBasicRev] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void loadStudentBasic(student.student_id).then((b) => {
      if (!cancelled) setBasic(b);
    });
    return () => {
      cancelled = true;
    };
  }, [student.student_id, basicRev]);
  useEffect(() => {
    document.getElementById("student-full")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [student.student_id]);
  const { user } = useAuth();
  const [comments, setComments] = useState<CommentRow[] | null>(null);
  // недописанный комментарий не пропадает при переходе на другую страницу
  const [body, setBody] = useDraft(`comment:${student.student_id}`, "");
  const [visibility, setVisibility] = useDraft<"team" | "family" | "office_hours">(`comment-to:${student.student_id}`, "team");
  const [version, setVersion] = useState(0);
  const mocks = studentMocks(student.student_id, results);
  const weak = weakTopics(studentPractices(student.student_id, results)).filter((t) => t.pct < 80).slice(0, 3);
  const [oh, setOh] = useState<StudentOhNote[]>([]);
  const [digest, setDigest] = useState<Digest | null>(null);

  // Сводка с прошлой обратной связи — чтобы не искать данные по разным страницам
  useEffect(() => {
    let cancelled = false;
    void lastFamilyFeedback(student.student_id)
      .then((last) => loadStudentDigest(student.student_id, last, results))
      .then((d) => {
        if (!cancelled) setDigest(d);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [student.student_id, results, version]);

  useEffect(() => {
    let cancelled = false;
    void loadStudentOhNotes(student.student_id).then((n) => {
      if (!cancelled) setOh(n);
    });
    return () => {
      cancelled = true;
    };
  }, [student.student_id]);

  useEffect(() => {
    let cancelled = false;
    void loadComments(student.student_id)
      .then((c) => {
        if (!cancelled) setComments(c);
      })
      .catch(() => {
        if (!cancelled) setComments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [student.student_id, version]);

  // Office hours: отметки с занятий office hours + заметки учителей «Неделя N · …» (раздел office hours)
  const ohItems = [
    ...oh.map((n) => ({ key: `oh-${n.lesson_id}`, date: n.lesson_date, title: n.title, attended: n.attended, comment: n.comment, author: "", commentId: null as string | null, mine: false })),
    ...(comments ?? [])
      .filter((c) => c.section === "office_hours")
      .map((c) => {
        const [first, ...rest] = c.body.split("\n");
        return {
          key: `c-${c.id}`,
          date: isoDate(new Date(c.created_at)),
          title: first.trim(),
          attended: true,
          comment: rest.join("\n").trim(),
          author: c.author_name,
          commentId: c.id as string | null,
          mine: c.author_id === user?.id,
        };
      }),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section id="student-full" className="sp-rise sp-glass scroll-mt-4 rounded-3xl border border-gold/30 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-2xl font-light text-navy">{student.full_name}</h3>
            <PreviewButton studentId={student.student_id} name={student.full_name} />
          </div>
          <p className="mt-1 text-sm text-muted">
            Цель {student.target_score ?? "—"}
            {mocks.length ? ` · сейчас ${mocks.at(-1)?.result.total} (${mocks.at(-1)?.mock.title}: Verbal ${mocks.at(-1)?.result.verbal}, Math ${mocks.at(-1)?.result.math})` : " · моков пока нет"}
          </p>
          {weak.length ? <p className="mt-1 text-sm text-muted">Слабые темы: {weak.map((w) => `${w.name} ${w.pct}%`).join(", ")}</p> : null}
        </div>
        <button type="button" onClick={onClose} className="text-sm text-muted hover:text-navy">
          Закрыть
        </button>
      </div>

      {basic ? (
        <BasicInfo
          key={`${basic.id}-${basicRev}`}
          basic={basic}
          canEdit={canEdit}
          today={today}
          onSave={(b) => run(() => saveStudentBasic(b), "Данные ученика сохранены").then((ok) => {
            if (ok) setBasicRev((v) => v + 1);
            return ok;
          })}
        />
      ) : null}

      <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
        <StudentSatStats
          studentId={student.student_id}
          results={results}
          target={student.target_score}
          entrance={basic ? { date: basic.entrance_date, result: basic.entrance_result, note: basic.entrance_note } : null}
        />
      </div>

      <FeedbackEditor studentId={student.student_id} />

      {ohItems.length ? (
        <div className="mt-4 rounded-2xl border border-violet-500/30 bg-violet-500/[0.05] px-4 py-3">
          <p className="text-xs uppercase tracking-[0.12em] text-muted">
            Office hours{oh.length ? ` · пришёл ${oh.filter((n) => n.attended).length} раз` : ""} · видят только сотрудники
          </p>
          <ul className="mt-2 space-y-2 text-sm">
            {(allOh ? ohItems : ohItems.slice(0, 3)).map((n) => (
              <li key={n.key} className="text-navy">
                <span className="text-xs text-muted">
                  {fmtDay(n.date)}
                  {n.title && n.title !== "Office hours" ? ` · ${n.title}` : ""}
                  {n.attended ? "" : " · не пришёл"}
                  {n.author ? ` · ${n.author}` : ""}
                </span>
                {n.comment ? <span className="block whitespace-pre-wrap">{n.comment}</span> : null}
                {n.commentId && n.mine ? (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm("Удалить заметку?")) return;
                      if (await run(() => deleteComment(n.commentId as string), "Заметка удалена")) setVersion((v) => v + 1);
                    }}
                    className="text-xs text-burgundy hover:underline"
                  >
                    удалить
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {ohItems.length > 3 ? (
            <button type="button" onClick={() => setAllOh((v) => !v)} className="mt-2 text-xs text-gold hover:underline" aria-expanded={allOh}>
              {allOh ? "Свернуть" : `Показать все (${ohItems.length})`}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 space-y-2">
        <StudentDigestPanel digest={digest} showOhNotes={false} />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={!digest}
            onClick={() => {
              if (!digest) return;
              if (body.trim() && !window.confirm("Заменить написанный текст черновиком?")) return;
              setBody(familyDraft(student.full_name.trim().split(/\s+/).at(-1) ?? student.full_name, digest));
              setVisibility("family");
            }}
          >
            Черновик по данным
          </Button>
          <span className="text-xs text-muted">Подставит цифры в комментарий для ученика и родителя — допишите своими словами.</span>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Комментарий к ученику" className="min-h-32" aria-label="Комментарий" />
        <div className="flex flex-col gap-2">
          <div role="group" aria-label="Кто увидит" className="flex flex-col gap-1 text-sm">
            <label className="flex items-center gap-2 text-navy">
              <input type="radio" className="accent-[#cbb073]" checked={visibility === "team"} onChange={() => setVisibility("team")} />
              только команда
            </label>
            <label className="flex items-center gap-2 text-navy">
              <input type="radio" className="accent-[#cbb073]" checked={visibility === "family"} onChange={() => setVisibility("family")} />
              увидят ученик и родитель
            </label>
            <label className="flex items-center gap-2 text-navy">
              <input type="radio" className="accent-[#cbb073]" checked={visibility === "office_hours"} onChange={() => setVisibility("office_hours")} />
              в office hours
            </label>
          </div>
          <Button
            type="button"
            disabled={!body.trim()}
            onClick={() =>
              void run(async () => {
                await addComment(student.student_id, visibility === "office_hours" ? "team" : visibility, body, visibility === "office_hours" ? "office_hours" : "general");
                // очищаем сразу, до перезагрузки — чтобы не стереть уже начатый следующий комментарий
                setBody("");
                setVersion((v) => v + 1);
              }, "Комментарий добавлен")
            }
          >
            Добавить
          </Button>
        </div>
      </div>

      <ul className="mt-4 space-y-2">
        {(comments ?? [])
          .filter((c) => c.section !== "office_hours")
          .map((c) => (
          <li key={c.id} className={`rounded-2xl px-4 py-3 text-sm ${c.visibility === "team" ? "bg-gold/[0.08]" : "bg-sky-300/[0.06]"}`}>
            <p className="text-[11px] uppercase tracking-[0.12em] text-muted">
              {c.visibility === "team" ? "Только для команды" : "Увидят ученик и родитель"} · {c.author_name || "—"} ·{" "}
              {new Date(c.created_at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-navy">{c.body}</p>
            {c.author_id === user?.id ? (
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm("Удалить комментарий?")) return;
                  if (await run(() => deleteComment(c.id), "Комментарий удалён")) setVersion((v) => v + 1);
                }}
                className="mt-1 text-xs text-burgundy hover:underline"
              >
                удалить
              </button>
            ) : null}
          </li>
        ))}
        {comments && comments.length === 0 ? <li className="text-sm text-muted">Комментариев пока нет.</li> : null}
      </ul>

      {/* Редко нужно: официальный SAT и вступительный — по кнопке */}
      {canEdit ? (
        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={extra === "official" ? "secondary" : "ghost"} onClick={() => setExtra((v) => (v === "official" ? null : "official"))}>
              {extra === "official" ? "Скрыть" : "+ Официальный SAT"}
            </Button>
            <Button type="button" variant={extra === "entrance" ? "secondary" : "ghost"} onClick={() => setExtra((v) => (v === "entrance" ? null : "entrance"))}>
              {extra === "entrance" ? "Скрыть" : basic?.entrance_result ? "Вступительный экзамен" : "+ Вступительный экзамен"}
            </Button>
          </div>
          {extra === "official" ? <OfficialSatResults studentId={student.student_id} startAdding /> : null}
          {extra === "entrance" && basic ? (
            <EntranceForm
              key={`e-${basic.id}-${basicRev}`}
              basic={basic}
              onSave={(b) =>
                run(() => saveStudentEntrance(b), "Вступительный экзамен сохранён").then((ok) => {
                  if (ok) {
                    setBasicRev((v) => v + 1);
                    setExtra(null);
                  }
                })
              }
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// ---------------- Моки ----------------

function Mocks({
  groupsData,
  results,
  manager,
  canEditGroup,
  run,
  today,
}: {
  groupsData: GroupsData;
  results: ResultsData;
  manager: boolean;
  canEditGroup: (id: string | null) => boolean;
  run: Run;
  today: string;
}) {
  const streams = groupsData.streams;
  const [streamChoice, setStreamChoice] = useDraft<string | null>("mocks:stream", null);
  const streamId = streamChoice ?? streams.at(-1)?.id ?? "";
  const [openMock, setOpenMock] = useDraft<string | null>("mocks:open", null);
  const [creating, setCreating] = useDraft("mocks:creating", false);
  const mocks = results.mocks.filter((m) => m.stream_id === streamId);
  const streamGroups = new Set(groupsData.groups.filter((g) => g.stream_id === streamId).map((g) => g.id));
  const roster = groupsData.roster.filter((r) => r.group_id && streamGroups.has(r.group_id));
  const open = mocks.find((m) => m.id === openMock) ?? null;
  const groupName = (id: string | null) => groupsData.groups.find((g) => g.id === id)?.name ?? "";

  if (streams.length === 0) return <p className="text-sm text-muted">Сначала создайте поток на странице «SAT · группы».</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
        <Label htmlFor="mock-stream">Поток</Label>
        <Select id="mock-stream" value={streamId} onChange={(e) => setStreamChoice(e.target.value)}>
          {streams.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        </div>
        {manager ? (
          <Button type="button" variant={creating ? "secondary" : "primary"} onClick={() => setCreating((v) => !v)} className="ml-auto">
            {creating ? "Отмена" : "+ Мок"}
          </Button>
        ) : null}
      </div>

      {creating ? (
        <NewMockForm
          defaultTitle={`Mock ${mocks.filter((m) => (m.kind ?? "full") === "full").length + 1}`}
          defaultPartialTitle={`Partial ${mocks.filter((m) => m.kind === "partial").length + 1}`}
          today={today}
          onSubmit={async (title, date, note, kind) => {
            const ok = await run(() => createMock({ streamId, title, date, note, kind }), `${title} добавлен`);
            if (ok) setCreating(false);
            return ok;
          }}
        />
      ) : null}

      <div className="flex flex-wrap gap-2">
        {mocks.map((m) => {
          const n = results.mockResults.filter((r) => r.mock_id === m.id).length;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={openMock === m.id}
              onClick={() => setOpenMock((id) => (id === m.id ? null : m.id))}
              className={`rounded-2xl border px-4 py-2.5 text-left text-sm transition ${openMock === m.id ? "border-gold bg-gold/15" : "border-white/10 hover:border-white/30"}`}
            >
              <span className="block text-navy">
                {m.title}
                {m.kind === "partial" ? (
                  <span className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${SAT_COLORS.partial}1a`, color: SAT_COLORS.partial }}>
                    Partial
                  </span>
                ) : null}
              </span>
              <span className="block text-xs text-muted">
                {fmtDay(m.mock_date)} · {n} из {roster.length}
              </span>
              {m.note ? <span className="block max-w-[14rem] truncate text-xs italic text-muted">{m.note}</span> : null}
            </button>
          );
        })}
        {mocks.length === 0 ? <p className="text-sm text-muted">Моков в этом потоке пока нет.</p> : null}
      </div>

      {open && manager ? <MockMeta key={`meta-${open.id}-${open.mock_date}-${open.note}-${open.title}`} mock={open} run={run} /> : open?.note ? <p className="text-sm text-muted">Комментарий: {open.note}</p> : null}

      {open ? (
        <ScoreEditor
          key={open.id}
          draftKey={`scores:${open.id}`}
          title={`${open.title} · ${fmtDay(open.mock_date)}`}
          roster={roster}
          groupName={groupName}
          columns={["Verbal", "Math"]}
          min={200}
          max={800}
          initial={(studentId) => {
            const r = results.mockResults.find((x) => x.mock_id === open.id && x.student_id === studentId);
            return [r?.verbal ?? null, r?.math ?? null];
          }}
          canEdit={(r) => canEditGroup(r.group_id)}
          extra={(values) =>
            values[0] !== null && values[1] !== null ? String((values[0] ?? 0) + (values[1] ?? 0)) : open.kind === "partial" && (values[0] ?? values[1]) !== null ? String(values[0] ?? values[1]) : "—"
          }
          extraLabel="Итог"
          onSave={(rows) =>
            run(
              () => saveMockResults(open.id, rows.map((r) => ({ studentId: r.studentId, verbal: r.values[0], math: r.values[1] })), open.kind === "partial"),
              `${open.title}: баллы сохранены`,
            )
          }
          onDelete={
            manager
              ? () => {
                  if (!window.confirm(`Удалить «${open.title}» вместе со всеми баллами?`)) return;
                  void run(async () => {
                    await deleteMock(open.id);
                    setOpenMock(null);
                  }, "Мок удалён");
                }
              : undefined
          }
          pasteHint="ФИО; Verbal; Math — по строке на ученика"
        />
      ) : null}
    </div>
  );
}

function NewMockForm({
  defaultTitle,
  defaultPartialTitle,
  today,
  onSubmit,
}: {
  defaultTitle: string;
  defaultPartialTitle: string;
  today: string;
  onSubmit: (title: string, date: string | null, note: string, kind: MockKind) => Promise<boolean>;
}) {
  const [kind, setKind, forgetKind] = useDraft<MockKind>("newmock:kind", "full");
  const [title, setTitle, forgetTitle] = useDraft("newmock:title", defaultTitle);
  const [date, setDate, forgetDate] = useDraft("newmock:date", today);
  const [note, setNote, forgetNote] = useDraft("newmock:note", "");
  const [busy, setBusy] = useState(false);
  return (
    <section className="sp-rise flex flex-wrap items-end gap-3 rounded-3xl border border-gold/25 bg-[#162030] px-5 py-5 sm:px-6">
      <div>
        <Label htmlFor="nm-kind">Вид</Label>
        <Select
          id="nm-kind"
          value={kind}
          onChange={(e) => {
            const k = e.target.value as MockKind;
            if (title === (kind === "full" ? defaultTitle : defaultPartialTitle)) setTitle(k === "full" ? defaultTitle : defaultPartialTitle);
            setKind(k);
          }}
          className="w-44"
        >
          <option value="full">Mock test</option>
          <option value="partial">Partial mock</option>
        </Select>
      </div>
      <div>
        <Label htmlFor="nm-title">Название</Label>
        <Input id="nm-title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-48" placeholder="BB 8" />
      </div>
      <div>
        <Label htmlFor="nm-date">Дата (можно позже)</Label>
        <Input id="nm-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
      </div>
      <div className="min-w-56 flex-1">
        <Label htmlFor="nm-note">Комментарий</Label>
        <Input id="nm-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bluebook 8, писали в 8:00…" />
      </div>
      <Button
        type="button"
        disabled={busy || !title.trim()}
        onClick={async () => {
          setBusy(true);
          if (await onSubmit(title, date || null, note, kind)) [forgetKind, forgetTitle, forgetDate, forgetNote].forEach((f) => f());
          setBusy(false);
        }}
      >
        Создать
      </Button>
      <p className="w-full text-xs text-muted">
        Мок общий для всего потока: баллы вносят учителя групп. Дату можно оставить пустой и добавить позже.
        {kind === "partial" ? " Partial mock — можно внести только одну часть (Verbal или Math); в лучший балл и прогресс не идёт." : ""}
      </p>
    </section>
  );
}

/** Название, дата (можно пустая) и комментарий мока — правит руководитель. */
function MockMeta({ mock, run }: { mock: ResultsData["mocks"][number]; run: Run }) {
  const [title, setTitle] = useState(mock.title);
  const [date, setDate] = useState(mock.mock_date ?? "");
  const [note, setNote] = useState(mock.note);
  const changed = title.trim() !== mock.title || (date || null) !== mock.mock_date || note.trim() !== mock.note;
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 px-4 py-3">
      <div>
        <Label htmlFor="mm-title">Название</Label>
        <Input id="mm-title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-44" />
      </div>
      <div>
        <Label htmlFor="mm-date">Дата</Label>
        <Input id="mm-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
      </div>
      <div className="min-w-56 flex-1">
        <Label htmlFor="mm-note">Комментарий к моку</Label>
        <Input id="mm-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Что за тест, условия, общая цель…" />
      </div>
      <Button type="button" variant="secondary" disabled={!changed || !title.trim()} onClick={() => void run(() => updateMock(mock.id, { title: title.trim(), mock_date: date || null, note: note.trim() }), "Мок сохранён")}>
        Сохранить мок
      </Button>
    </div>
  );
}

function ScoreEditor({
  draftKey,
  title,
  roster,
  groupName,
  columns,
  min,
  max,
  initial,
  canEdit,
  extra,
  extraLabel,
  onSave,
  onDelete,
  pasteHint,
}: {
  draftKey: string;
  title: string;
  roster: RosterRow[];
  groupName: (id: string | null) => string;
  columns: string[];
  min: number;
  max: number;
  initial: (studentId: string) => (number | null)[];
  canEdit: (r: RosterRow) => boolean;
  extra: (values: (number | null)[]) => string;
  extraLabel: string;
  onSave: (rows: { studentId: string; values: (number | null)[] }[]) => Promise<boolean>;
  onDelete?: () => void;
  pasteHint: string;
}) {
  const [saved] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(roster.map((r) => [r.student_id, initial(r.student_id).map((v) => (v === null ? "" : String(v)))])),
  );
  // черновик — только исправленные строки, остальное из базы
  const [edits, setEdits, forgetEdits] = useDraft<Record<string, string[]>>(draftKey, {});
  const values = { ...saved, ...edits };
  const [paste, setPaste] = useDraft(`${draftKey}:paste`, "");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const editable = roster.filter(canEdit);
  const parsed = paste.trim() ? parsePaste(paste, editable, columns.length) : [];
  const bad = (v: string) => v !== "" && (toInt(v) === null || (toInt(v) as number) < min || (toInt(v) as number) > max);
  const invalid = editable.some((r) => {
    const vals = values[r.student_id] ?? [];
    const filled = vals.filter((v) => v !== "").length;
    return vals.some(bad) || (filled > 0 && filled < columns.length);
  });

  return (
    <section className="sp-rise sp-glass rounded-3xl border border-gold/30 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-xl font-light text-navy">{title}</h3>
        <div className="flex gap-2">
          {editable.length ? (
            <button type="button" onClick={() => setPasteOpen((v) => !v)} className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-navy hover:border-gold/60">
              Вставить из таблицы
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" onClick={onDelete} className="rounded-full border border-burgundy/40 px-3 py-1.5 text-xs text-burgundy hover:bg-burgundy/10">
              Удалить
            </button>
          ) : null}
        </div>
      </div>

      {pasteOpen ? (
        <div className="mt-3 space-y-2">
          <Textarea value={paste} onChange={(e) => setPaste(e.target.value)} className="min-h-28 font-mono" placeholder={pasteHint} aria-label="Вставка из таблицы" />
          {parsed.length ? (
            <p className="text-xs text-muted">
              Найдено {parsed.filter((p) => !p.problem).length} из {parsed.length}.
              {parsed
                .filter((p) => p.problem)
                .map((p) => ` Строка ${p.line} (${p.name || "пусто"}): ${p.problem}.`)
                .join("")}
            </p>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            disabled={!parsed.some((p) => !p.problem)}
            onClick={() => {
              setEdits((prev) => {
                const next = { ...prev };
                parsed.filter((p) => !p.problem && p.studentId).forEach((p) => (next[p.studentId as string] = p.values.map(String)));
                return next;
              });
              setPasteOpen(false);
              setPaste("");
            }}
          >
            Подставить в таблицу
          </Button>
        </div>
      ) : null}

      {roster.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Учеников нет.</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th className="px-4 py-2.5 font-normal">Student</th>
                {columns.map((c) => (
                  <th key={c} className="px-3 py-2.5 font-normal">
                    {c}
                  </th>
                ))}
                <th className="px-3 py-2.5 font-normal">{extraLabel}</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((r) => {
                const vals = values[r.student_id] ?? columns.map(() => "");
                const ok = canEdit(r);
                return (
                  <tr key={r.student_id} className="border-b border-white/[0.04]">
                    <td className="px-4 py-2 text-navy">
                      {r.full_name}
                      {groupName(r.group_id) ? <span className="block text-xs text-muted">{groupName(r.group_id)}</span> : null}
                    </td>
                    {columns.map((c, i) => (
                      <td key={c} className="px-3 py-2">
                        <Input
                          value={vals[i] ?? ""}
                          disabled={!ok}
                          inputMode="numeric"
                          aria-label={`${c}: ${r.full_name}`}
                          onChange={(e) =>
                            setEdits((prev) => {
                              const row = [...(prev[r.student_id] ?? saved[r.student_id] ?? columns.map(() => ""))];
                              row[i] = e.target.value.replace(/\D/g, "").slice(0, 3);
                              return { ...prev, [r.student_id]: row };
                            })
                          }
                          className={`w-24 ${bad(vals[i] ?? "") ? "border-burgundy/60" : ""}`}
                        />
                      </td>
                    ))}
                    <td className="px-3 py-2 text-navy">{extra(vals.map((v) => toInt(v)))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {invalid ? <p className="mt-2 text-xs text-burgundy">Проверьте числа: от {min} до {max}{columns.length > 1 ? ", заполните все разделы" : ""}.</p> : null}
      {editable.length ? (
        <Button
          type="button"
          className="mt-4"
          disabled={busy || invalid}
          onClick={async () => {
            setBusy(true);
            const ok = await onSave(editable.map((r) => ({ studentId: r.student_id, values: (values[r.student_id] ?? []).map((v) => (v === "" ? null : toInt(v))) })));
            if (ok) forgetEdits();
            setBusy(false);
          }}
        >
          {busy ? "Сохраняю…" : "Сохранить"}
        </Button>
      ) : (
        <p className="mt-3 text-xs text-muted">Вносить баллы могут учителя этих групп, старший учитель и руководитель.</p>
      )}
    </section>
  );
}

/** Базовая информация об ученике — сверху карточки: школа, класс, день рождения, контакты, важное. */
function BasicInfo({ basic, canEdit, today, onSave }: { basic: StudentBasic; canEdit: boolean; today: string; onSave: (b: StudentBasic) => Promise<unknown> }) {
  const [edit, setEdit] = useDraft(`basic-edit:${basic.id}`, false);
  const [b, setB, forgetB] = useDraft(`basic:${basic.id}`, basic);
  const age = ageOf(basic.birth_date, today);
  const set = (k: keyof StudentBasic) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setB((x) => ({ ...x, [k]: e.target.value }));
  if (!edit) {
    const birthday = basic.birth_date ? new Date(`${basic.birth_date}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : null;
    return (
      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <dl className="grid flex-1 gap-x-6 gap-y-1 sm:grid-cols-3">
            <Info label="Школа" value={[basic.class_name, basic.school].filter(Boolean).join(" ")} />
            <Info label="День рождения" value={birthday ? `${birthday}${age !== null ? ` (${age} лет)` : ""}` : ""} />
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-muted">Телефон ученика</dt>
              <dd className="text-navy">
                <Phone value={basic.phone} />
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-muted">Родитель</dt>
              <dd className="text-navy">
                {basic.parent_name ? <span className="mr-1">{basic.parent_name}</span> : null}
                {basic.parent_phone || !basic.parent_name ? <Phone value={basic.parent_phone} /> : null}
              </dd>
            </div>
            <Info label="Логин" value={basic.email} />
          </dl>
          {canEdit ? (
            <button type="button" onClick={() => setEdit(true)} className="text-xs text-gold hover:underline">
              изменить
            </button>
          ) : null}
        </div>
        {basic.sat_note ? <p className="mt-2 rounded-xl bg-gold/[0.08] px-3 py-2 text-navy">Важно: {basic.sat_note}</p> : null}
      </div>
    );
  }
  return (
    <div className="mt-3 grid gap-3 rounded-2xl border border-gold/30 px-4 py-3 sm:grid-cols-3">
      <div>
        <Label htmlFor="bi-school">Школа</Label>
        <Input id="bi-school" value={b.school} onChange={set("school")} />
      </div>
      <div>
        <Label htmlFor="bi-class">Класс</Label>
        <Input id="bi-class" value={b.class_name} onChange={set("class_name")} />
      </div>
      <div>
        <Label htmlFor="bi-birth">День рождения</Label>
        <Input id="bi-birth" type="date" value={b.birth_date ?? ""} onChange={set("birth_date")} />
      </div>
      <div>
        <Label htmlFor="bi-phone">Телефон ученика</Label>
        <Input id="bi-phone" value={b.phone} onChange={set("phone")} />
      </div>
      <div>
        <Label htmlFor="bi-pname">Родитель</Label>
        <Input id="bi-pname" value={b.parent_name} onChange={set("parent_name")} />
      </div>
      <div>
        <Label htmlFor="bi-pphone">Телефон родителя</Label>
        <Input id="bi-pphone" value={b.parent_phone} onChange={set("parent_phone")} />
      </div>
      <div className="sm:col-span-3">
        <Label htmlFor="bi-note">Важное (видят только сотрудники)</Label>
        <Textarea id="bi-note" value={b.sat_note} onChange={set("sat_note")} className="min-h-16" placeholder="Например: готовится к олимпиаде, по средам кружок, нужен ранний SAT" />
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <Button
          type="button"
          onClick={async () => {
            if (!(await onSave(b))) return;
            forgetB();
            setEdit(false);
          }}
        >
          Сохранить
        </Button>
        <Button type="button" variant="ghost" onClick={() => { setB(basic); setEdit(false); }}>
          Отмена
        </Button>
      </div>
    </div>
  );
}

/** Телефон: звонок по нажатию и WhatsApp рядом. */
function Phone({ value }: { value: string }) {
  if (!value) return <span className="text-muted">—</span>;
  const tel = telHref(value);
  const wa = waHref(value);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      {tel ? (
        <a href={tel} className="whitespace-nowrap hover:underline">
          {value}
        </a>
      ) : (
        <span>{value}</span>
      )}
      {wa ? (
        <a href={wa} target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-600 hover:underline">
          WhatsApp
        </a>
      ) : null}
    </span>
  );
}

/** Контакты всей группы одной таблицей: ученик, его телефон, родитель и телефон родителя. */
function GroupContacts({ roster, onClose }: { roster: { student_id: string; full_name: string }[]; onClose: () => void }) {
  const [list, setList] = useState<StudentBasic[] | null>(null);
  const ids = roster.map((r) => r.student_id).join(",");
  useEffect(() => {
    let cancelled = false;
    void loadStudentsBasic(ids ? ids.split(",") : []).then((l) => {
      if (!cancelled) setList(l);
    });
    return () => {
      cancelled = true;
    };
  }, [ids]);
  const byId = new Map((list ?? []).map((b) => [b.id, b]));
  return (
    <section className="sp-glass rounded-3xl border px-5 py-4" aria-label="Контакты группы">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg text-navy">Контакты группы</h3>
        <button type="button" onClick={onClose} className="text-sm text-muted hover:text-navy">
          Закрыть
        </button>
      </div>
      {list === null ? (
        <p className="mt-2 text-sm text-muted">Загрузка…</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.1em] text-muted">
                <th className="py-1.5 pr-4 font-normal">Student</th>
                <th className="py-1.5 pr-4 font-normal">Телефон ученика</th>
                <th className="py-1.5 pr-4 font-normal">Родитель</th>
                <th className="py-1.5 pr-4 font-normal">Телефон родителя</th>
                <th className="py-1.5 font-normal">Логин</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((r) => {
                const b = byId.get(r.student_id);
                return (
                  <tr key={r.student_id} className="border-t border-white/[0.06]">
                    <td className="py-2 pr-4 text-navy">{r.full_name}</td>
                    <td className="py-2 pr-4 text-navy">
                      <Phone value={b?.phone ?? ""} />
                    </td>
                    <td className="py-2 pr-4 text-navy">{b?.parent_name || <span className="text-muted">—</span>}</td>
                    <td className="py-2 pr-4 text-navy">
                      <Phone value={b?.parent_phone ?? ""} />
                    </td>
                    <td className="py-2 text-muted">{b?.email || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">Пустые контакты можно заполнить в карточке ученика: нажмите на имя в таблице → «изменить».</p>
        </div>
      )}
    </section>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-[0.1em] text-muted">{label}</dt>
      <dd className="text-navy">{value || "—"}</dd>
    </div>
  );
}

/** Вступительный экзамен в свободном формате: «SAT 1350», «17/20», «12/14». */
function EntranceForm({ basic, onSave }: { basic: StudentBasic; onSave: (b: StudentBasic) => Promise<unknown> }) {
  const [b, setB] = useState(basic);
  const changed = b.entrance_date !== basic.entrance_date || b.entrance_result !== basic.entrance_result || b.entrance_note !== basic.entrance_note;
  return (
    <div className="mt-3 grid gap-3 rounded-2xl border border-white/10 px-4 py-3 sm:grid-cols-[10rem_14rem_1fr_auto] sm:items-end">
      <div>
        <Label htmlFor="en-date">Дата</Label>
        <Input id="en-date" type="date" value={b.entrance_date ?? ""} onChange={(e) => setB({ ...b, entrance_date: e.target.value || null })} />
      </div>
      <div>
        <Label htmlFor="en-result">Результат</Label>
        <Input id="en-result" value={b.entrance_result} onChange={(e) => setB({ ...b, entrance_result: e.target.value })} placeholder="SAT 1350 · 17/20 · 12/14" />
      </div>
      <div>
        <Label htmlFor="en-note">Комментарий к вступительному</Label>
        <Input id="en-note" value={b.entrance_note} onChange={(e) => setB({ ...b, entrance_note: e.target.value })} placeholder="Где писал, что показал" />
      </div>
      <Button type="button" disabled={!changed} onClick={() => void onSave(b)}>
        Сохранить
      </Button>
    </div>
  );
}
