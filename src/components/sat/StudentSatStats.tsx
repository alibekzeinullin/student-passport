"use client";

import { useEffect, useState } from "react";
import { fmtDay } from "@/lib/lessons";
import { mockSortKey, SECTION_LABELS, studentMocks, studentPractices, weakTopics, type ResultsData, type TopicScore } from "@/lib/results";
import { loadOfficial, loadRankHistory, type OfficialResult, type RankPoint } from "@/lib/sat-student";
import { SAT_COLORS } from "@/lib/sat-colors";
import { ScaleLegend, ScoreChip } from "@/components/sat/ScoreChip";

/**
 * Вся статистика ученика по SAT: динамика моков и официального SAT с местом в группе, практисы по темам
 * (Verbal и Math отдельно), слабые темы, вступительный экзамен. Одна и та же у учителя и у ученика
 * (ученик видит только своё место — без чужих имён и баллов).
 */
export function StudentSatStats({
  studentId,
  results,
  target,
  entrance,
  forStudent = false,
}: {
  studentId: string;
  results: ResultsData;
  target: number | null;
  entrance?: { date: string | null; result: string; note: string } | null;
  forStudent?: boolean;
}) {
  const [ranks, setRanks] = useState<RankPoint[]>([]);
  const [official, setOfficial] = useState<OfficialResult[]>([]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadRankHistory(studentId), loadOfficial(studentId).catch(() => [] as OfficialResult[])]).then(([r, o]) => {
      if (cancelled) return;
      setRanks(r);
      setOfficial(o);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId, results]);

  const mocks = studentMocks(studentId, results);
  const practices = studentPractices(studentId, results);
  const rows = [
    ...mocks.map((m) => ({
      key: m.mock.id,
      label: m.mock.title,
      date: m.mock.mock_date,
      sort: mockSortKey(m.mock),
      verbal: m.result.verbal ?? 0,
      math: m.result.math ?? 0,
      total: m.result.total ?? 0,
      kind: "mock" as const,
      place: ranks.find((r) => r.mock_id === m.mock.id) ?? null,
    })),
    ...official.map((o) => ({ key: o.id, label: "Официальный SAT", date: o.exam_date, sort: o.exam_date, verbal: o.verbal, math: o.math, total: o.total, kind: "official" as const, place: null as RankPoint | null })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  const best = rows.reduce((m, r) => Math.max(m, r.total), 0);
  const first = rows[0]?.total ?? null;
  const last = rows.at(-1)?.total ?? null;

  const bySection = (k: "verbal" | "math") => practices.filter((p) => p.section === k);
  const weak = (k: "verbal" | "math") => weakTopics(bySection(k)).filter((t) => t.pct < 80);

  return (
    <div className="space-y-4">
      {/* Сводка */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Цель" value={target ?? "—"} accent />
        <Stat label="Сейчас" value={last ?? "—"} hint={first !== null && last !== null && rows.length > 1 ? `${last - first >= 0 ? "+" : ""}${last - first} с начала` : undefined} />
        <Stat label="Лучший результат" value={best || "—"} />
        <Stat label="До цели" value={target && last !== null ? Math.max(0, target - last) : "—"} hint={target && last !== null && last >= target ? "цель достигнута" : undefined} />
      </div>

      {/* Динамика */}
      <section className="rounded-2xl border border-white/10 px-4 py-3">
        <p className="text-xs uppercase tracking-[0.12em] text-muted">Динамика{forStudent ? " и ваше место в группе" : " и место в группе"}</p>
        {rows.length ? (
          <div className="mt-2">
            {/* телефон: экзамен — карточкой в две строки, всё видно без прокрутки вбок */}
            <ul className="sm:hidden">
              {rows.map((r, i) => {
                const diff = i ? r.total - rows[i - 1].total : null;
                return (
                  <li key={r.key} className="border-t border-navy/10 py-2 first:border-t-0">
                    <p className="flex items-baseline justify-between gap-3 text-sm text-navy">
                      <span className="min-w-0 break-words">
                        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: r.kind === "official" ? "#b8892c" : SAT_COLORS.mock }} />
                        {r.label}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {r.total}
                        {diff !== null ? <span className={`ml-1 text-xs ${diff >= 0 ? "text-emerald-600" : "text-burgundy"}`}>{`${diff >= 0 ? "+" : ""}${diff}`}</span> : null}
                      </span>
                    </p>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 pl-[18px] text-xs tabular-nums text-muted">
                      <span>
                        <span style={{ color: SAT_COLORS.verbal }}>Verbal</span> {r.verbal}
                      </span>
                      <span>
                        <span style={{ color: SAT_COLORS.math }}>Math</span> {r.math}
                      </span>
                      {r.date ? <span>{fmtDay(r.date)}</span> : null}
                      {r.place ? <span>место {r.place.place} из {r.place.total_students}</span> : null}
                    </p>
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1.5 pr-3 font-normal">Экзамен</th>
                  <th className="px-2 py-1.5 font-normal">Дата</th>
                  <th className="px-2 py-1.5 font-normal" style={{ color: SAT_COLORS.verbal }}>
                    Verbal
                  </th>
                  <th className="px-2 py-1.5 font-normal" style={{ color: SAT_COLORS.math }}>
                    Math
                  </th>
                  <th className="px-2 py-1.5 font-normal">Всего</th>
                  <th className="px-2 py-1.5 font-normal">Место</th>
                  <th className="w-40 px-2 py-1.5 font-normal" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const prev = rows[i - 1];
                  const diff = prev ? r.total - prev.total : null;
                  return (
                    <tr key={r.key} className="border-t border-white/[0.06]">
                      <td className="py-1.5 pr-3 text-navy">
                        <span
                          className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
                          style={{ background: r.kind === "official" ? "#b8892c" : SAT_COLORS.mock }}
                        />
                        {r.label}
                      </td>
                      <td className="px-2 py-1.5 text-muted">{r.date ? fmtDay(r.date) : "—"}</td>
                      <td className="px-2 py-1.5 text-navy">{r.verbal}</td>
                      <td className="px-2 py-1.5 text-navy">{r.math}</td>
                      <td className="px-2 py-1.5 font-semibold text-navy">
                        {r.total}
                        {diff !== null ? <span className={`ml-1 text-xs ${diff >= 0 ? "text-emerald-600" : "text-burgundy"}`}>{`${diff >= 0 ? "+" : ""}${diff}`}</span> : null}
                      </td>
                      <td className="px-2 py-1.5 text-navy">{r.place ? `${r.place.place} из ${r.place.total_students}` : "—"}</td>
                      <td className="px-2 py-1.5">
                        <div className="relative h-2 rounded-full bg-navy/10">
                          <div className="h-2 rounded-full" style={{ width: `${Math.min(100, (r.total / 1600) * 100)}%`, background: r.kind === "official" ? "#b8892c" : "#5b6b8c" }} />
                          {target ? <div className="absolute top-[-3px] h-3.5 w-0.5 bg-burgundy" style={{ left: `${(target / 1600) * 100}%` }} title={`Цель ${target}`} /> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            <p className="mt-1 text-xs text-muted"><span className="hidden sm:inline">Красная черта — цель. </span>Место — по ученикам вашей группы{forStudent ? ", чужих имён и баллов здесь нет" : ""}.</p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">Моков пока не было.</p>
        )}
        {entrance?.result ? (
          <p className="mt-2 text-sm text-navy">
            <span className="text-muted">Вступительный{entrance.date ? ` (${fmtDay(entrance.date)})` : ""}:</span> <span className="font-semibold">{entrance.result}</span>
            {entrance.note ? <span className="text-muted"> · {entrance.note}</span> : null}
          </p>
        ) : null}
      </section>

      {/* Практисы по темам */}
      <section className="rounded-2xl border border-white/10 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-muted">Практисы по темам</p>
          <ScaleLegend />
        </div>
        {practices.length ? (
          <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2">
            {(["verbal", "math"] as const).map((k) => (
              <div key={k} className="min-w-0">
                <p className="text-sm font-semibold" style={{ color: SAT_COLORS[k] }}>
                  {SECTION_LABELS[k]}
                </p>
                <TopicList list={weakTopics(bySection(k))} all={bySection(k)} />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">Практисов пока не было.</p>
        )}
      </section>

      {/* Слабые темы */}
      {weak("verbal").length || weak("math").length ? (
        <section className="rounded-2xl border border-burgundy/25 bg-burgundy/[0.04] px-4 py-3">
          <p className="text-xs uppercase tracking-[0.12em] text-muted">Слабые темы — что подтянуть</p>
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            {(["verbal", "math"] as const).map((k) => (
              <p key={k} className="text-sm text-navy">
                <span className="font-semibold" style={{ color: SAT_COLORS[k] }}>
                  {SECTION_LABELS[k]}:
                </span>{" "}
                {weak(k).length ? weak(k).map((t) => `${t.name} (${t.pct}%)`).join(", ") : "нет"}
              </p>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Stat({ label, value, hint, accent = false }: { label: string; value: React.ReactNode; hint?: string; accent?: boolean }) {
  return (
    <div className={`rounded-2xl border px-4 py-3 ${accent ? "border-gold/60 bg-gold/[0.12]" : "border-white/10"}`}>
      <p className="text-xs uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className={`mt-0.5 text-2xl ${accent ? "font-semibold text-gold" : "font-light text-navy"}`}>{value}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/** Темы раздела: последний результат цветом, при нажатии — история попыток. */
function TopicList({ list, all }: { list: TopicScore[]; all: TopicScore[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!list.length) return <p className="mt-1 text-sm text-muted">—</p>;
  return (
    <ul className="mt-1 space-y-1">
      {list.map((t) => {
        const key = t.topicId ?? t.name;
        const history = all.filter((p) => (p.topicId ?? p.name) === key);
        return (
          <li key={key} className="text-sm">
            <button type="button" onClick={() => setOpen(open === key ? null : key)} className="flex w-full items-center gap-2 text-left" aria-expanded={open === key}>
              <span className="min-w-0 flex-1 break-words text-navy sm:truncate">{t.name}</span>
              <ScoreChip p={t.pct}>{t.pct}%</ScoreChip>
            </button>
            {open === key ? (
              <ul className="mb-1 ml-2 mt-1 border-l border-white/10 pl-3 text-xs text-muted">
                {history.map((h) => (
                  <li key={h.practiceId}>
                    {fmtDay(h.date)} · {h.pct}%{h.attempts > 1 ? ` · попыток: ${h.attempts}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
