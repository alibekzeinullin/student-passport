"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { MathText } from "@/components/tests/MathText";
import { SCALE, scaleColor } from "@/lib/score-scale";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Field";
import type { GroupsData } from "@/lib/groups";
import type { TopicRow } from "@/lib/results";
import {
  approveSection,
  canApproveSection,
  deleteAttempt,
  loadApprovals,
  rescoreTest,
  scaled,
  transferToMock,
  type AnswerRow,
  type ApprovalRow,
  type AttemptRow,
  type TestFull,
} from "@/lib/tests";

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<boolean>;

function pct(a: number, b: number): number {
  return b > 0 ? Math.round((100 * a) / b) : 0;
}

/** Плашка с процентом/счётом, цвет — по шкале. */
function Chip({ p, children, title }: { p: number; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-block min-w-[2.4rem] rounded px-1.5 py-0.5 text-center font-semibold tabular-nums text-white" style={{ background: scaleColor(p) }}>
      {children}
    </span>
  );
}

function ScaleLegend() {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[11px] text-muted">
      {SCALE.map((x) => (
        <span key={x.label} className="rounded px-1.5 py-0.5 text-white" style={{ background: x.color }}>
          {x.label}
        </span>
      ))}
    </span>
  );
}

/** Отчёт по тесту: ученики, темы (у кого проблемы), отдельные вопросы. */
export function TestReport({
  full,
  groups,
  topics,
  attempts: allAttempts,
  answers,
  canEditGroup,
  canEdit,
  run,
}: {
  full: TestFull;
  groups: GroupsData;
  topics: TopicRow[];
  attempts: AttemptRow[];
  answers: AnswerRow[];
  canEditGroup: (groupId: string) => boolean;
  canEdit: boolean;
  run: Run;
}) {
  const [groupId, setGroupId] = useState<string>("all");
  const [openTopic, setOpenTopic] = useState<string | null>(null);
  const [view, setView] = useState<"students" | "topics" | "questions" | "matrix">("matrix");
  const [openWeak, setOpenWeak] = useState<Set<string>>(new Set());
  // Отчёт — по первой попытке; перерешивание практиса показываем отдельно
  const attempts = useMemo(() => allAttempts.filter((a) => (a.try_no ?? 1) === 1), [allAttempts]);
  const retakeOf = useMemo(() => new Map(allAttempts.filter((a) => a.try_no === 2).map((a) => [a.student_id, a])), [allAttempts]);
  const isPractice = full.test.kind === "practice";

  const assignmentGroup = useMemo(() => new Map(full.assignments.map((a) => [a.id, a.group_id])), [full.assignments]);
  const groupName = (id: string) => groups.groups.find((g) => g.id === id)?.name ?? "группа";
  const nameOf = useMemo(() => new Map(groups.roster.map((r) => [r.student_id, r.full_name])), [groups.roster]);
  const qById = useMemo(() => new Map(full.questions.map((q) => [q.id, q])), [full.questions]);
  const secById = useMemo(() => new Map(full.sections.map((s) => [s.id, s])), [full.sections]);
  const topicOf = (qid: string) => {
    const q = qById.get(qid);
    if (!q) return "—";
    return q.topic_id ? (topics.find((t) => t.id === q.topic_id)?.name ?? "Без темы") : q.topic_label || "Без темы";
  };

  const groupIds = full.assignments.map((a) => a.group_id);
  const inScope = (gid: string | undefined) => groupId === "all" || gid === groupId;
  const scopeAttempts = attempts.filter((a) => inScope(assignmentGroup.get(a.assignment_id)));
  const finished = scopeAttempts.filter((a) => a.finished_at);
  const finishedIds = new Set(finished.map((a) => a.id));
  const scopeAnswers = answers.filter((x) => finishedIds.has(x.attempt_id));
  const roster = groups.roster.filter((r) => r.group_id && groupIds.includes(r.group_id) && inScope(r.group_id));
  const attemptOf = new Map(scopeAttempts.map((a) => [a.student_id, a]));
  const students = Array.from(new Set([...roster.map((r) => r.student_id), ...scopeAttempts.map((a) => a.student_id)]));

  // По темам
  const byTopic = (() => {
    const m = new Map<string, { correct: number; total: number; perStudent: Map<string, { c: number; t: number }>; section: string }>();
    for (const a of scopeAnswers) {
      const t = topicOf(a.question_id);
      const q = qById.get(a.question_id);
      const sec = q ? (secById.get(q.section_id)?.section ?? "") : "";
      const att = finished.find((x) => x.id === a.attempt_id);
      if (!att) continue;
      const row = m.get(t) ?? { correct: 0, total: 0, perStudent: new Map(), section: sec };
      row.total += 1;
      if (a.is_correct) row.correct += 1;
      const ps = row.perStudent.get(att.student_id) ?? { c: 0, t: 0 };
      ps.t += 1;
      if (a.is_correct) ps.c += 1;
      row.perStudent.set(att.student_id, ps);
      m.set(t, row);
    }
    return Array.from(m.entries())
      .map(([topic, r]) => ({ topic, ...r, pct: pct(r.correct, r.total), weak: Array.from(r.perStudent.entries()).filter(([, v]) => v.c / v.t < 0.5).map(([sid]) => sid) }))
      .sort((a, b) => a.pct - b.pct);
  })();

  // По вопросам
  const byQuestion = full.sections.flatMap((s) =>
    full.questions
      .filter((q) => q.section_id === s.id)
      .sort((a, b) => a.position - b.position)
      .map((q) => {
        const list = scopeAnswers.filter((a) => a.question_id === q.id);
        const right = list.filter((a) => a.is_correct).length;
        const wrong = new Map<string, number>();
        list.filter((a) => !a.is_correct && a.answer).forEach((a) => wrong.set(a.answer.toUpperCase(), (wrong.get(a.answer.toUpperCase()) ?? 0) + 1));
        const top = Array.from(wrong.entries()).sort((a, b) => b[1] - a[1])[0];
        const studentOf = (attemptId: string) => finished.find((x) => x.id === attemptId)?.student_id ?? "";
        const wrongNames = list.filter((a) => !a.is_correct).map((a) => nameOf.get(studentOf(a.attempt_id)) ?? "ученик");
        const times = list.map((a) => a.time_ms ?? 0).filter((x) => x > 0);
        const avgSec = times.length ? Math.round(times.reduce((x, y) => x + y, 0) / times.length / 1000) : null;
        return { q, s, total: list.length, right, empty: list.filter((a) => !a.answer).length, top, wrongNames, avgSec };
      }),
  );

  // По ученикам: баллы по модулям, слабые темы
  const sectionScore = (attemptId: string, sectionId: string) => {
    const qs = full.questions.filter((q) => q.section_id === sectionId);
    const got = scopeAnswers.filter((a) => a.attempt_id === attemptId && qs.some((q) => q.id === a.question_id)).reduce((s, a) => s + Number(a.points_awarded ?? 0), 0);
    return { got, max: qs.reduce((s, q) => s + q.points, 0) };
  };
  const sectionPct = (attemptId: string, kind: "verbal" | "math"): number | null => {
    const secs = full.sections.filter((s) => s.section === kind);
    if (!secs.length) return null;
    let got = 0;
    let max = 0;
    secs.forEach((s) => {
      const r = sectionScore(attemptId, s.id);
      got += r.got;
      max += r.max;
    });
    return max > 0 ? got / max : null;
  };
  const weakOf = (sid: string) => byTopic.filter((t) => t.weak.includes(sid)).map((t) => t.topic);

  // Модули по разделам: Verbal М1, М2…, Math М1, М2…
  const bySection = (["verbal", "math"] as const)
    .map((k) => ({ kind: k, mods: full.sections.filter((s) => s.section === k).sort((a, b) => a.position - b.position) }))
    .filter((x) => x.mods.length);
  const avg = finished.length ? Math.round(finished.reduce((s, a) => s + pct(a.score ?? 0, a.max_score ?? 0), 0) / finished.length) : null;
  const hasBoth = full.sections.some((s) => s.section === "verbal") && full.sections.some((s) => s.section === "math");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Группа" className="!w-56">
          <option value="all">Все группы</option>
          {groupIds.map((g) => (
            <option key={g} value={g}>
              {groupName(g)}
            </option>
          ))}
        </Select>
        <p className="text-sm text-muted">
          Завершили <span className="text-navy">{finished.length}</span> из {students.length}
          {avg !== null ? (
            <>
              {" "}
              · средний результат <span className="text-navy">{avg}%</span>
            </>
          ) : null}
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          {canEdit && finished.length ? (
            <Button type="button" variant="ghost" onClick={() => void run(async () => rescoreTest(full.test.id), "Результаты пересчитаны по текущему ключу")}>
              Пересчитать
            </Button>
          ) : null}
        </div>
      </div>

      {(full.test.kind === "full_mock" || full.test.kind === "partial_mock") && finished.length ? (
        <Approvals full={full} groups={groups} attempts={attempts} canEditGroup={canEditGroup} run={run} />
      ) : null}

      <div role="tablist" className="flex w-fit flex-wrap rounded-full border border-white/10 p-1 text-sm">
        {(
          [
            ["matrix", "Кто как ответил"],
            ["topics", "По темам"],
            ["students", "По ученикам"],
            ["questions", "По вопросам"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`rounded-full px-4 py-1.5 ${view === k ? "bg-gold font-semibold text-gold-ink" : "text-muted hover:text-navy"}`}>
            {label}
          </button>
        ))}
      </div>

      {!finished.length ? (
        <p className="rounded-3xl border border-dashed border-white/15 px-4 py-8 text-center text-sm text-muted">Пока никто не завершил тест.</p>
      ) : view === "topics" ? (
        <section className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
          <h3 className="text-lg text-navy">Темы — от самой проблемной</h3>
          <p className="mt-1 text-sm text-muted">Доля верных ответов группы. Нажмите на тему — кто из учеников набрал по ней меньше 50%.</p>
          <ul className="mt-3 space-y-1.5">
            {byTopic.map((t) => (
              <li key={t.topic} className="rounded-2xl border border-white/10">
                <button type="button" aria-expanded={openTopic === t.topic} onClick={() => setOpenTopic(openTopic === t.topic ? null : t.topic)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm">
                  <span className="min-w-0 flex-1 truncate text-navy">
                    {t.topic} <span className="text-xs text-muted">· {t.section === "math" ? "Math" : "Verbal"}</span>
                  </span>
                  <span className="h-1.5 w-32 rounded-full bg-navy/10">
                    <span className="block h-1.5 rounded-full" style={{ width: `${t.pct}%`, background: scaleColor(t.pct) }} />
                  </span>
                  <span className="w-14 text-right">
                    <Chip p={t.pct}>{t.pct}%</Chip>
                  </span>
                  <span className="w-28 text-right text-xs text-muted">{t.weak.length ? `слабо у ${t.weak.length}` : "у всех ок"}</span>
                </button>
                {openTopic === t.topic ? (
                  <div className="border-t border-white/[0.07] px-3 py-2 text-sm">
                    {t.weak.length ? (
                      <p className="text-navy">Меньше 50%: {t.weak.map((sid) => nameOf.get(sid) ?? "ученик").join(", ")}</p>
                    ) : (
                      <p className="text-muted">Все справились хотя бы наполовину.</p>
                    )}
                    <ul className="mt-2 grid gap-x-6 gap-y-0.5 text-xs sm:grid-cols-2">
                      {Array.from(t.perStudent.entries())
                        .sort((x, y) => x[1].c / x[1].t - y[1].c / y[1].t)
                        .map(([sid, v]) => (
                          <li key={sid} className="flex justify-between gap-2">
                            <span className="truncate text-navy">{nameOf.get(sid) ?? "ученик"}</span>
                            <span className="shrink-0">
                              <span className="text-emerald-600">✓ {v.c}</span> <span className="text-burgundy">✗ {v.t - v.c}</span>
                            </span>
                          </li>
                        ))}
                    </ul>
                    <p className="mt-1 text-xs text-muted">
                      Верных ответов {t.correct} из {t.total}
                    </p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : view === "matrix" ? (
        <Matrix sections={full.sections} questions={full.questions} attempts={finished} answers={scopeAnswers} nameOf={nameOf} topicOf={topicOf} />
      ) : view === "students" ? (
        <section className="sp-glass overflow-x-auto rounded-3xl border">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th rowSpan={2} className="px-4 py-2.5 align-bottom font-normal">
                  Ученик
                </th>
                {bySection.map((g) => (
                  <th key={g.kind} colSpan={g.mods.length + (g.mods.length > 1 ? 1 : 0)} className="border-b border-white/[0.07] px-3 pt-2.5 pb-1 text-center font-semibold" style={{ color: g.kind === "math" ? "#2a9d8f" : "#4f6bd8" }}>
                    {g.kind === "math" ? "Math" : "Reading and Writing"}
                  </th>
                ))}
                {hasBoth ? (
                  <th rowSpan={2} className="px-3 py-2.5 align-bottom font-normal">
                    ≈ SAT
                  </th>
                ) : null}
                {isPractice ? (
                  <th rowSpan={2} className="px-3 py-2.5 align-bottom font-normal">
                    Перерешал
                  </th>
                ) : null}
                <th rowSpan={2} className="px-3 py-2.5 align-bottom font-normal">
                  Слабые темы
                </th>
                <th rowSpan={2} className="px-3 py-2.5 font-normal" />
              </tr>
              <tr className="border-b border-white/[0.07] text-left text-xs text-muted">
                {bySection.flatMap((g) => [
                  ...g.mods.map((m, i) => (
                    <th key={m.id} className="px-3 pb-2 text-center font-normal">
                      Модуль {i + 1}
                    </th>
                  )),
                  ...(g.mods.length > 1
                    ? [
                        <th key={`${g.kind}-sum`} className="px-3 pb-2 text-center font-semibold text-navy">
                          Раздел
                        </th>,
                      ]
                    : []),
                ])}
              </tr>
            </thead>
            <tbody>
              {students
                .map((sid) => ({ sid, a: attemptOf.get(sid) }))
                .sort((x, y) => (y.a?.score ?? -1) / (y.a?.max_score || 1) - (x.a?.score ?? -1) / (x.a?.max_score || 1))
                .map(({ sid, a }) => {
                  const gid = a ? assignmentGroup.get(a.assignment_id) : groups.roster.find((r) => r.student_id === sid)?.group_id;
                  const done = Boolean(a?.finished_at);
                  const weak = done ? weakOf(sid) : [];
                  const retake = retakeOf.get(sid);
                  return (
                    <tr key={sid} className="border-b border-white/[0.04] align-top">
                      <td className="px-4 py-2.5 text-navy">
                        {nameOf.get(sid) ?? "Ученик"}
                        {a && a.tab_switches > 0 ? <span className="block text-xs text-gold">уходил со страницы: {a.tab_switches}</span> : null}
                        {!a ? <span className="block text-xs text-muted">не начинал</span> : !done ? <span className="block text-xs text-gold">проходит</span> : null}
                      </td>
                      {bySection.flatMap((g) => {
                        const cells = g.mods.map((m) => {
                          if (!done || !a) return <td key={m.id} className="px-3 py-2.5 text-center text-muted">—</td>;
                          const r = sectionScore(a.id, m.id);
                          return (
                            <td key={m.id} className="px-3 py-2.5 text-center">
                              <Chip p={pct(r.got, r.max)} title={`${pct(r.got, r.max)}%`}>
                                {r.got}/{r.max}
                              </Chip>
                            </td>
                          );
                        });
                        if (g.mods.length > 1) {
                          let got = 0;
                          let max = 0;
                          if (done && a)
                            g.mods.forEach((m) => {
                              const r = sectionScore(a.id, m.id);
                              got += r.got;
                              max += r.max;
                            });
                          cells.push(
                            <td key={`${g.kind}-sum`} className="px-3 py-2.5 text-center font-semibold text-navy">
                              {done ? `${got}/${max} · ${pct(got, max)}%` : "—"}
                            </td>,
                          );
                        }
                        return cells;
                      })}
                      {hasBoth ? (
                        <td className="px-3 py-2.5 text-navy">{done && a ? `${scaled(sectionPct(a.id, "verbal") ?? 0) + scaled(sectionPct(a.id, "math") ?? 0)}` : "—"}</td>
                      ) : null}
                      {isPractice ? (
                        <td className="px-3 py-2.5 text-navy">
                          {retake?.finished_at ? (
                            <Chip p={pct(retake.score ?? 0, retake.max_score ?? 0)}>
                              {retake.score}/{retake.max_score}
                            </Chip>
                          ) : retake ? (
                            <span className="text-xs text-gold">решает</span>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-3 py-2.5 text-xs text-navy">
                        {weak.length ? (
                          openWeak.has(sid) ? (
                            <>
                              {weak.join(", ")}{" "}
                              <button type="button" className="text-muted hover:underline" onClick={() => setOpenWeak((v) => new Set([...v].filter((x) => x !== sid)))}>
                                скрыть
                              </button>
                            </>
                          ) : (
                            <button type="button" className="text-gold hover:underline" onClick={() => setOpenWeak((v) => new Set(v).add(sid))}>
                              показать ({weak.length})
                            </button>
                          )
                        ) : done ? (
                          "—"
                        ) : (
                          ""
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {a && gid && canEditGroup(gid) ? (
                          <button
                            type="button"
                            className="text-xs text-burgundy hover:underline"
                            onClick={() => {
                              if (window.confirm(`Сбросить попытку ${nameOf.get(sid) ?? "ученика"}? Ответы удалятся, ученик сможет пройти заново.`)) void run(() => deleteAttempt(a.id), "Попытка сброшена");
                            }}
                          >
                            сбросить
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          <p className="px-4 pb-3 pt-1 text-xs text-muted">
            Баллы по модулям: набрано / максимум. {hasBoth ? "≈ SAT — примерный балл: каждый раздел 200–800 по доле набранных баллов." : ""} Слабые темы — меньше 50% верных.
          </p>
        </section>
      ) : (
        <section className="sp-glass overflow-x-auto rounded-3xl border">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th className="px-4 py-2.5 font-normal">Вопрос</th>
                <th className="px-3 py-2.5 font-normal">Тема</th>
                <th className="px-3 py-2.5 font-normal">Верно</th>
                <th className="px-3 py-2.5 font-normal">Частый неверный</th>
                <th className="px-3 py-2.5 font-normal">Без ответа</th>
                <th className="px-3 py-2.5 font-normal">Ошиблись</th>
                <th className="px-3 py-2.5 font-normal">Ср. время</th>
              </tr>
            </thead>
            <tbody>
              {byQuestion.map(({ q, s, total, right, empty, top, wrongNames, avgSec }) => {
                const p = pct(right, total);
                return (
                  <tr key={q.id} className="border-b border-white/[0.04]">
                    <td className="px-4 py-2 text-navy">
                      {s.section === "math" ? "Math" : "Verbal"} · {s.position}.{q.position}
                      <span className="block max-w-xs truncate text-xs text-muted">{(q.stem || q.passage).slice(0, 80)}</span>
                    </td>
                    <td className="px-3 py-2 text-xs text-navy">{topicOf(q.id)}</td>
                    <td className="px-3 py-2">{total ? <Chip p={p}>{`${p}% (${right}/${total})`}</Chip> : "—"}</td>
                    <td className="px-3 py-2 text-xs text-navy">{top ? `${top[0]} — ${top[1]} уч.` : "—"}</td>
                    <td className="px-3 py-2 text-xs text-muted">{empty || "—"}</td>
                    <td className="max-w-[16rem] px-3 py-2 text-xs text-navy">{wrongNames.length ? wrongNames.join(", ") : "—"}</td>
                    <td className="px-3 py-2 text-xs text-navy">{avgSec !== null ? secLabel(avgSec) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function ruPlural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/** Пороги «обратите внимание» */
const FAST_TOTAL = 0.7; // весь тест заметно быстрее обычного времени группы (меньше 70%)
const STALL_X = 3; // на одном задании в 3 раза дольше обычного…
const STALL_MIN_MS = 90_000; // …и дольше полутора минут
const GUESS_MS = 15_000; // неверный ответ быстрее 15 с — похоже на «наугад»
const GUESS_MIN = 3; // таких ответов хотя бы три

type MatrixRow = { a: AttemptRow; list: (AnswerRow | undefined)[]; right: number; wrong: number; empty: number; time: number };

/** Тревожные знаки по практису: слишком быстро, застревал, наугад, пропуски, уходил со вкладки */
function Attention({
  rows,
  cols,
  med,
  nameOf,
  label,
}: {
  rows: MatrixRow[];
  cols: { q: TestFull["questions"][number] }[];
  med: Map<string, number>;
  nameOf: Map<string, string>;
  label: (qid: string) => string;
}) {
  const totals = rows.filter((r) => r.time > 0).map((r) => r.time);
  const usual = median(totals);
  const items = rows
    .map((r) => {
      const flags: { kind: "fast" | "stall" | "guess" | "empty" | "tabs"; text: string }[] = [];
      if (usual > 0 && r.time > 0 && r.time < usual * FAST_TOTAL && totals.length >= 3) {
        flags.push({ kind: "fast", text: `весь тест за ${secLabel(Math.round(r.time / 1000))} — обычно ${secLabel(Math.round(usual / 1000))}` });
      }
      const stalls = cols
        .map(({ q }, i) => ({ q, x: r.list[i], m: med.get(q.id) ?? 0 }))
        .filter(({ x, m }) => x && m > 0 && x.time_ms >= STALL_MIN_MS && x.time_ms > m * STALL_X)
        .sort((p, q) => (q.x?.time_ms ?? 0) - (p.x?.time_ms ?? 0));
      if (stalls.length) {
        flags.push({
          kind: "stall",
          text: `застрял: ${stalls
            .slice(0, 3)
            .map(({ q, x, m }) => `${label(q.id)} — ${secLabel(Math.round((x?.time_ms ?? 0) / 1000))} (обычно ${secLabel(Math.round(m / 1000))})`)
            .join(", ")}${stalls.length > 3 ? ` и ещё ${stalls.length - 3}` : ""}`,
        });
      }
      const guesses = r.list.filter((x) => x && x.answer && !x.is_correct && x.time_ms > 0 && x.time_ms < GUESS_MS);
      if (guesses.length >= GUESS_MIN) flags.push({ kind: "guess", text: `похоже на «наугад»: ${guesses.length} ${ruPlural(guesses.length, "неверный ответ", "неверных ответа", "неверных ответов")} быстрее ${GUESS_MS / 1000} с` });
      if (r.empty > 0 && r.a.finished_at) {
        const names = cols.filter((_, i) => !r.list[i]?.answer).map(({ q }) => label(q.id));
        flags.push({ kind: "empty", text: `без ответа: ${r.empty} (${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""})` });
      }
      if (r.a.tab_switches >= 3) flags.push({ kind: "tabs", text: `уходил со вкладки ${r.a.tab_switches} раз` });
      return { r, flags };
    })
    .filter((x) => x.flags.length);
  if (!items.length) return null;
  const TONE: Record<string, string> = {
    fast: "bg-orange-500/15 text-orange-800",
    stall: "bg-sky-500/15 text-sky-800",
    guess: "bg-burgundy/15 text-burgundy",
    empty: "bg-navy/10 text-navy",
    tabs: "bg-violet-500/15 text-violet-800",
  };
  return (
    <div className="mx-4 mt-3 rounded-2xl border border-orange-400/40 bg-orange-400/[0.06] px-4 py-3" role="region" aria-label="Обратите внимание">
      <p className="text-sm font-semibold text-navy">⚠ Обратите внимание · {items.length}</p>
      <ul className="mt-2 space-y-1.5">
        {items.map(({ r, flags }) => (
          <li key={r.a.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
            <span className="font-medium text-navy">{nameOf.get(r.a.student_id) ?? "Ученик"}</span>
            {flags.map((f) => (
              <span key={f.kind} className={`rounded-md px-2 py-0.5 text-xs ${TONE[f.kind]}`}>
                {f.text}
              </span>
            ))}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">
        Слишком быстро — весь тест меньше чем за 70% обычного времени группы; застрял — на задании в {STALL_X} раза дольше обычного и больше 1,5 мин; «наугад» — {GUESS_MIN}+ неверных ответа быстрее {GUESS_MS / 1000} с.
      </p>
    </div>
  );
}

function secLabel(sec: number): string {
  return sec >= 60 ? `${Math.floor(sec / 60)} мин ${String(sec % 60).padStart(2, "0")} с` : `${sec} с`;
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Вариант ответа с текстом: «B — текст варианта». */
function answerText(q: TestFull["questions"][number], a: string): string {
  if (!a) return "";
  if (q.kind !== "choice") return a;
  const i = a.toUpperCase().charCodeAt(0) - 65;
  const opt = q.options[i];
  return opt ? `${a.toUpperCase()} — ${opt}` : a;
}

/**
 * Таблица «ученик × вопрос»: ✓/✗ с ответом ученика, итоги по ученику и по вопросу (цвет — по шкале из 7 ступеней).
 * «Показать время» — секунды на вопрос в каждой клетке: оранжевым долго (в 1,5 раза дольше медианы группы), голубым быстро.
 * Наведение на клетку — весь ответ ученика и верный ответ; нажатие — подробности по вопросу под таблицей.
 */
function Matrix({
  sections,
  questions,
  attempts,
  answers,
  nameOf,
  topicOf,
}: {
  sections: TestFull["sections"];
  questions: TestFull["questions"];
  attempts: AttemptRow[];
  answers: AnswerRow[];
  nameOf: Map<string, string>;
  topicOf: (qid: string) => string;
}) {
  const [showTime, setShowTime] = useState(false);
  const [hover, setHover] = useState<{ qid: string; attemptId: string | null; x: number; y: number } | null>(null);
  const [openQ, setOpenQ] = useState<string | null>(null);
  const cols = sections
    .slice()
    .sort((a, b) => a.position - b.position)
    .flatMap((s) =>
      questions
        .filter((q) => q.section_id === s.id)
        .sort((a, b) => a.position - b.position)
        .map((q) => ({ q, s })),
    );
  const ans = new Map(answers.map((a) => [`${a.attempt_id}:${a.question_id}`, a]));
  const med = new Map(cols.map(({ q }) => [q.id, median(answers.filter((a) => a.question_id === q.id && a.time_ms > 0).map((a) => a.time_ms))]));
  const rows = attempts
    .map((a) => {
      const list = cols.map(({ q }) => ans.get(`${a.id}:${q.id}`));
      const right = list.filter((x) => x?.is_correct).length;
      const empty = list.filter((x) => !x?.answer).length;
      const time = list.reduce((s, x) => s + (x?.time_ms ?? 0), 0);
      return { a, list, right, wrong: cols.length - right - empty, empty, time };
    })
    .sort((x, y) => y.right - x.right);
  const hasTime = answers.some((a) => a.time_ms > 0);
  const label = (qid: string) => {
    const c = cols.find((x) => x.q.id === qid);
    return c ? `${c.s.section === "math" ? "Math" : "Verbal"} ${c.s.position}.${c.q.position}` : "";
  };
  const point = (e: React.MouseEvent, qid: string, attemptId: string | null) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setHover({ qid, attemptId, x: r.left + r.width / 2, y: r.bottom });
  };
  const open = (qid: string) => {
    setOpenQ((v) => (v === qid ? null : qid));
    setHover(null);
    window.setTimeout(() => document.getElementById("matrix-question")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
  };
  const hq = hover ? cols.find((c) => c.q.id === hover.qid)?.q : null;
  const hx = hover && hover.attemptId ? ans.get(`${hover.attemptId}:${hover.qid}`) : undefined;
  const ha = hover && hover.attemptId ? attempts.find((a) => a.id === hover.attemptId) : undefined;

  return (
    <section className="sp-glass rounded-3xl border">
      <div className="flex flex-wrap items-center gap-3 px-4 pt-3 text-xs text-muted">
        <span>
          <span className="text-emerald-600">✓</span> верно · <span className="text-burgundy">✗ B</span> неверно (что выбрал) · — без ответа. Наведите на клетку — весь ответ, нажмите — разбор вопроса.
        </span>
        {hasTime ? (
          <button
            type="button"
            aria-pressed={showTime}
            onClick={() => setShowTime((v) => !v)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${showTime ? "border-gold bg-gold text-gold-ink" : "border-white/20 text-navy hover:border-gold/60"}`}
          >
            {showTime ? "Скрыть время" : "Показать время"}
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-2 text-xs text-muted">
        Доля верных: <ScaleLegend />
        {showTime ? (
          <span className="ml-2">
            Время, сек: <span className="rounded bg-orange-400/30 px-1">долго</span> — в 1,5 раза дольше, чем у группы обычно; <span className="rounded bg-sky-400/30 px-1">быстро</span> — в 2 раза быстрее.
          </span>
        ) : null}
      </div>
      <Attention rows={rows} cols={cols} med={med} nameOf={nameOf} label={label} />
      <div className="overflow-x-auto">
        <table className="mt-2 text-xs">
          <thead>
            <tr className="border-b border-white/[0.07] text-muted">
              <th className="sticky left-0 z-10 bg-[var(--background)] px-3 py-2 text-left font-normal">Ученик</th>
              {cols.map(({ q, s }) => (
                <th key={q.id} className="px-1 py-2 text-center font-normal">
                  <button type="button" onClick={() => open(q.id)} title={topicOf(q.id)} className={`rounded px-0.5 hover:underline ${openQ === q.id ? "ring-1 ring-gold" : ""}`}>
                    <span className={s.section === "math" ? "text-[#4f6bd8]" : "text-gold"}>{s.section === "math" ? "M" : "V"}</span>
                    {q.position}
                  </button>
                </th>
              ))}
              <th className="px-3 py-2 text-left font-normal">✓ / ✗ / —{showTime ? " · время" : ""}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ a, list, right, wrong, empty, time }) => (
              <tr key={a.id} className="border-b border-white/[0.04]">
                <td className="sticky left-0 z-10 max-w-[12rem] truncate bg-[var(--background)] px-3 py-1.5 text-sm text-navy">{nameOf.get(a.student_id) ?? "Ученик"}</td>
                {list.map((x, i) => {
                  const q = cols[i].q;
                  const ms = x?.time_ms ?? 0;
                  const m = med.get(q.id) ?? 0;
                  const slow = !ms || !m ? "" : ms > m * 1.5 ? "bg-orange-400/30" : ms < m / 2 ? "bg-sky-400/30" : "";
                  return (
                    <td key={q.id} className="px-0.5 py-1 text-center align-top">
                      <button
                        type="button"
                        onMouseEnter={(e) => point(e, q.id, a.id)}
                        onMouseLeave={() => setHover(null)}
                        onFocus={(e) => point(e as unknown as React.MouseEvent, q.id, a.id)}
                        onBlur={() => setHover(null)}
                        onClick={() => open(q.id)}
                        aria-label={`${nameOf.get(a.student_id) ?? "Ученик"}, ${label(q.id)}: ${x?.is_correct ? "верно" : x?.answer ? `неверно, ответ ${x.answer}` : "без ответа"}`}
                        className={`inline-block min-w-[1.9rem] rounded px-1 py-0.5 ${x?.is_correct ? "bg-emerald-500/15 text-emerald-700" : x?.answer ? "bg-burgundy/15 text-burgundy" : "text-muted"}`}
                      >
                        {x?.is_correct ? "✓" : x?.answer ? `✗ ${x.answer.length > 3 ? x.answer.slice(0, 3) + "…" : x.answer}` : "—"}
                      </button>
                      {showTime ? <span className={`mt-0.5 block rounded tabular-nums text-navy ${slow}`}>{ms ? Math.round(ms / 1000) : "—"}</span> : null}
                    </td>
                  );
                })}
                <td className="whitespace-nowrap px-3 py-1.5 text-sm">
                  <Chip p={pct(right, cols.length)} title={`${pct(right, cols.length)}% верно`}>
                    {right}
                  </Chip>{" "}
                  / <span className="text-burgundy">{wrong}</span> / <span className="text-muted">{empty}</span>
                  {showTime ? <span className="block text-xs text-navy">{secLabel(Math.round(time / 1000))}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-muted">
              <td className="sticky left-0 z-10 bg-[var(--background)] px-3 py-2 text-left">Верно</td>
              {cols.map(({ q }, idx) => {
                const c = rows.filter((r) => r.list[idx]?.is_correct).length;
                const p = pct(c, rows.length);
                return (
                  <td key={q.id} className="px-0.5 py-2 text-center">
                    <button type="button" onClick={() => open(q.id)} onMouseEnter={(e) => point(e, q.id, null)} onMouseLeave={() => setHover(null)}>
                      <Chip p={p}>
                        {c}/{rows.length}
                      </Chip>
                    </button>
                  </td>
                );
              })}
              <td />
            </tr>
            {showTime ? (
              <tr className="text-muted">
                <td className="sticky left-0 z-10 bg-[var(--background)] px-3 py-1 text-left">Обычно, сек</td>
                {cols.map(({ q }) => {
                  const m = med.get(q.id) ?? 0;
                  return (
                    <td key={q.id} className="px-0.5 py-1 text-center tabular-nums">
                      {m ? Math.round(m / 1000) : "—"}
                    </td>
                  );
                })}
                <td />
              </tr>
            ) : null}
          </tfoot>
        </table>
      </div>

      {openQ ? (
        <QuestionDetail
          q={cols.find((c) => c.q.id === openQ)!.q}
          label={label(openQ)}
          topic={topicOf(openQ)}
          rows={rows.map((r) => ({ name: nameOf.get(r.a.student_id) ?? "Ученик", x: r.list[cols.findIndex((c) => c.q.id === openQ)] }))}
          medianMs={med.get(openQ) ?? 0}
          onClose={() => setOpenQ(null)}
        />
      ) : null}

      {hover && hq && typeof document !== "undefined"
        ? createPortal(
            <div
              role="tooltip"
              className="pointer-events-none fixed z-[100] w-[min(90vw,22rem)] -translate-x-1/2 rounded-xl border border-navy/15 bg-white p-3 text-xs leading-relaxed text-[#1f2a44] shadow-2xl"
              style={{ left: Math.min(Math.max(hover.x, 180), window.innerWidth - 180), top: hover.y + 6 }}
            >
              <p className="font-semibold">
                {label(hq.id)} · {topicOf(hq.id)}
              </p>
              {ha ? (
                <>
                  <p className="mt-1">{nameOf.get(ha.student_id) ?? "Ученик"}</p>
                  {hx?.answer ? (
                    <p className={hx.is_correct ? "text-emerald-700" : "text-[#b4232f]"}>
                      {hx.is_correct ? "✓ " : "✗ "}Ответ: <MathText text={answerText(hq, hx.answer)} />
                    </p>
                  ) : (
                    <p className="text-[#6b7280]">Без ответа</p>
                  )}
                  {hx && hx.time_ms > 0 ? <p className="text-[#6b7280]">Время: {secLabel(Math.round(hx.time_ms / 1000))}</p> : null}
                </>
              ) : null}
              {!hx?.is_correct ? (
                <p className="mt-1 text-emerald-700">
                  Верно: <MathText text={answerText(hq, hq.answer)} />
                </p>
              ) : null}
              <p className="mt-1 text-[#6b7280]">Нажмите — разбор вопроса</p>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}

/** Разбор вопроса под таблицей: текст, варианты, верный ответ, кто что ответил. */
function QuestionDetail({
  q,
  label,
  topic,
  rows,
  medianMs,
  onClose,
}: {
  q: TestFull["questions"][number];
  label: string;
  topic: string;
  rows: { name: string; x: AnswerRow | undefined }[];
  medianMs: number;
  onClose: () => void;
}) {
  const by = new Map<string, string[]>();
  rows.forEach(({ name, x }) => {
    const k = x?.answer ? x.answer.toUpperCase() : "";
    by.set(k, [...(by.get(k) ?? []), name]);
  });
  const right = rows.filter((r) => r.x?.is_correct).length;
  const p = pct(right, rows.length);
  return (
    <div id="matrix-question" className="m-4 rounded-2xl border border-gold/40 bg-white/[0.03] p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-semibold text-navy">
          {label} · {topic}
        </p>
        <Chip p={p}>
          {right}/{rows.length} верно
        </Chip>
        {medianMs ? <span className="text-xs text-muted">обычно {secLabel(Math.round(medianMs / 1000))}</span> : null}
        <button type="button" onClick={onClose} className="ml-auto text-xs text-muted hover:text-navy">
          ✕ закрыть
        </button>
      </div>
      {q.passage ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-muted">Текст к вопросу</summary>
          <MathText text={q.passage} className="mt-1 block text-navy" />
        </details>
      ) : null}
      <MathText text={q.stem} className="mt-2 block text-navy" />
      {q.kind === "choice" ? (
        <ul className="mt-3 space-y-1.5">
          {q.options.map((o, i) => {
            const L = String.fromCharCode(65 + i);
            const ok = q.answer.toUpperCase() === L;
            const who = by.get(L) ?? [];
            return (
              <li key={L} className={`rounded-xl border px-3 py-2 ${ok ? "border-emerald-500/60 bg-emerald-500/10" : who.length ? "border-burgundy/30 bg-burgundy/5" : "border-white/10"}`}>
                <span className="font-semibold text-navy">{L}.</span> <MathText text={o} className="text-navy" /> {ok ? <span className="text-xs font-semibold text-emerald-600">— верный</span> : null}
                {who.length ? <span className="mt-0.5 block text-xs text-muted">{who.length}: {who.join(", ")}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-3 space-y-1 text-sm">
          <p className="text-emerald-600">Верный ответ: {q.answer}</p>
          {[...by.entries()]
            .filter(([k]) => k)
            .map(([k, names]) => (
              <p key={k} className="text-navy">
                <span className="font-mono">{k}</span> — {names.join(", ")}
              </p>
            ))}
        </div>
      )}
      {by.get("")?.length ? <p className="mt-2 text-xs text-muted">Без ответа: {by.get("")!.join(", ")}</p> : null}
    </div>
  );
}

/** Одобрение результатов учителями Verbal и Math (по группам) и перенос в моки — только после обоих. */
function Approvals({
  full,
  groups,
  attempts,
  canEditGroup,
  run,
}: {
  full: TestFull;
  groups: GroupsData;
  attempts: AttemptRow[];
  canEditGroup: (groupId: string) => boolean;
  run: Run;
}) {
  const [list, setList] = useState<ApprovalRow[]>([]);
  const [can, setCan] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(0);
  const sections = (["verbal", "math"] as const).filter((k) => full.sections.some((s) => s.section === k));
  const partial = full.test.kind === "partial_mock";
  const target = partial ? "Partial Mock Tests" : "Моки";
  const ids = full.assignments.map((a) => a.id).join(",");

  useEffect(() => {
    let cancelled = false;
    const asg = ids ? ids.split(",") : [];
    void (async () => {
      const rows = await loadApprovals(asg);
      const checks = await Promise.all(asg.flatMap((id) => sections.map(async (k) => [`${id}:${k}`, await canApproveSection(id, k)] as const)));
      if (cancelled) return;
      setList(rows);
      setCan(Object.fromEntries(checks));
    })();
    return () => {
      cancelled = true;
    };
    // sections меняется только вместе с тестом
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, tick, full.assignments]);

  const name = (uid: string) => groups.staff.find((s) => s.user_id === uid)?.full_name ?? "учитель";
  const groupName = (gid: string) => groups.groups.find((g) => g.id === gid)?.name ?? "группа";
  const act = async (fn: () => Promise<unknown>, done: string) => {
    if (await run(fn, done)) setTick((t) => t + 1);
  };

  return (
    <section className="sp-glass rounded-3xl border px-5 py-4" aria-label="Одобрение и перенос в моки">
      <h3 className="text-base text-navy">Перенос в {partial ? "Partial Mock Tests" : "моки"}</h3>
      <p className="mt-0.5 text-xs text-muted">
        {sections.length > 1
          ? `Учитель Verbal и учитель Math проверяют свои разделы и одобряют. Когда одобрены оба — баллы можно перенести в «${target}».`
          : `Учитель ${sections[0] === "math" ? "Math" : "Verbal"} проверяет раздел и одобряет — после этого баллы можно перенести в «Результаты → ${target}».`}
      </p>
      <ul className="mt-3 space-y-2">
        {full.assignments.map((asg) => {
          const done = attempts.filter((a) => a.assignment_id === asg.id && a.finished_at).length;
          const approved = (k: string) => list.find((x) => x.assignment_id === asg.id && x.section === k);
          const all = sections.every((k) => approved(k));
          return (
            <li key={asg.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 px-3 py-2 text-sm">
              <span className="min-w-[8rem] font-semibold text-navy">
                {groupName(asg.group_id)} <span className="text-xs font-normal text-muted">· сдали {done}</span>
              </span>
              {sections.map((k) => {
                const ap = approved(k);
                const mine = can[`${asg.id}:${k}`];
                return (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <span className="text-xs font-semibold" style={{ color: k === "math" ? "#2a9d8f" : "#4f6bd8" }}>
                      {k === "math" ? "Math" : "Verbal"}:
                    </span>
                    {ap ? (
                      <span className="text-xs text-emerald-600">
                        ✓ {name(ap.approved_by)}
                        {mine && !asg.mock_id ? (
                          <button type="button" className="ml-1 text-muted hover:underline" onClick={() => void act(() => approveSection(asg.id, k, false), "Одобрение снято")}>
                            снять
                          </button>
                        ) : null}
                      </span>
                    ) : mine && !asg.mock_id ? (
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Одобрить ${k === "math" ? "Math" : "Verbal"}`}
                        className="!px-3 !py-1 text-xs"
                        onClick={() => void act(() => approveSection(asg.id, k, true), `${k === "math" ? "Math" : "Verbal"} одобрен`)}
                      >
                        Одобрить
                      </Button>
                    ) : (
                      <span className="text-xs text-muted">ждём учителя</span>
                    )}
                  </span>
                );
              })}
              <span className="ml-auto">
                {asg.mock_id ? (
                  <span className="text-xs text-emerald-600">✓ перенесено в {partial ? "Partial Mock Tests" : "моки"}</span>
                ) : (
                  <Button
                    type="button"
                    disabled={!all || !done || !canEditGroup(asg.group_id)}
                    title={!all ? (sections.length > 1 ? "Нужны одобрения обоих учителей" : "Нужно одобрение учителя") : undefined}
                    onClick={() => {
                      if (!window.confirm(`Перенести баллы ${done} учеников группы ${groupName(asg.group_id)} в «${target}»? Шкала 200–800 примерная — по доле баллов.`)) return;
                      void act(() => transferToMock(asg.id), `Баллы перенесены в «Результаты → ${target}»`);
                    }}
                  >
                    {partial ? "Перенести в Partial Mock Tests" : "Перенести в моки"}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
