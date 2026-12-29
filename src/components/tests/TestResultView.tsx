"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MathText } from "@/components/tests/MathText";
import { loadAttemptResult, type AttemptResult } from "@/lib/tests";
import { domainOf, SAT_DOMAINS } from "@/lib/sat-domains";
import { scaleColor } from "@/lib/score-scale";
import { SAT_COLORS } from "@/lib/sat-colors";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

function pctOf(a: number, b: number): number {
  return b > 0 ? Math.round((100 * a) / b) : 0;
}


/** Результат теста для ученика: баллы, модули, темы; разбор — если учитель его открыл. */
export function TestResultView({ attemptId }: { attemptId: string }) {
  const [r, setR] = useState<AttemptResult | null>(null);
  const [error, setError] = useState("");
  const [onlyWrong, setOnlyWrong] = useState(true);
  // «Скрыть ответы»: вопросы без отметок «верно/неверно», без ответа ученика и правильного — чтобы проверить себя заново;
  // ответ открывается по кнопке у каждого вопроса
  const [clean, setClean] = useState(false);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    loadAttemptResult(attemptId)
      .then((x) => {
        if (!cancelled) setR(x);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  // разбор откроется сам — подгружаем его в нужную минуту, страницу обновлять не надо
  const reviewAt = r && !r.review_open && r.review_at ? r.review_at : null;
  useEffect(() => {
    if (!reviewAt) return;
    const wait = Math.max(1000, new Date(reviewAt).getTime() - Date.now() + 2000);
    if (wait > 6 * 3600000) return;
    const t = window.setTimeout(() => void loadAttemptResult(attemptId).then(setR).catch(() => undefined), wait);
    return () => window.clearTimeout(t);
  }, [reviewAt, attemptId]);

  if (error) return <p className="px-4 py-16 text-center text-burgundy">{error}</p>;
  if (!r) return <p className="px-4 py-16 text-center text-muted">Считаем результат…</p>;
  const p = pctOf(Number(r.score), Number(r.max_score));
  const weak = r.topics.filter((t) => Number(t.pct) < 80);
  const shown = r.questions.filter((q) => !onlyWrong || !q.is_correct);

  return (
    <div className="sp-rise mx-auto w-full max-w-[1920px] space-y-4 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      <Link href="/dashboard" className="text-sm text-muted hover:text-navy">
        ← В кабинет
      </Link>
      <section className="sp-glass rounded-3xl border px-6 py-6">
        <p className="text-xs uppercase tracking-[0.12em] text-muted">Тест завершён</p>
        <h2 className="mt-1 text-2xl font-light text-navy">{r.test_title}</h2>
        <p className="mt-3 flex items-baseline gap-3">
          <span className="text-5xl font-light text-gold">{Number(r.score)}</span>
          <span className="text-navy">из {Number(r.max_score)} баллов · {p}%</span>
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {r.sections.map((s, i) => (
            <div key={i} className="rounded-2xl border border-navy/10 px-4 py-3">
              <p className="text-sm text-navy">{s.title}</p>
              <p className="text-xs text-muted">
                {Number(s.score)} из {Number(s.max)} · {pctOf(Number(s.score), Number(s.max))}%
              </p>
            </div>
          ))}
        </div>
      </section>

      <KnowledgeAndSkills r={r} weak={weak.map((t) => t.topic)} />

      <section className="sp-glass rounded-3xl border px-6 py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg text-navy">Разбор</h3>
          {r.review_open ? (
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-navy">
                <input
                  type="checkbox"
                  checked={clean}
                  onChange={(e) => {
                    setClean(e.target.checked);
                    setRevealed(new Set());
                  }}
                />{" "}
                скрыть ответы
              </label>
              <label className="flex items-center gap-2 text-sm text-navy">
                <input type="checkbox" checked={onlyWrong} onChange={(e) => setOnlyWrong(e.target.checked)} /> только ошибки
              </label>
            </div>
          ) : null}
        </div>
        {!r.review_open ? (
          <>
            <p className="mt-1 text-sm text-muted">
              {reviewAt
                ? `Правильные ответы откроются сами в ${new Date(reviewAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })} — через 10 минут после конца времени теста.`
                : "Правильные ответы откроет учитель."}{" "}
              Пока видно, где были ошибки.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.questions.map((q, i) => (
                <span
                  key={i}
                  title={`${q.section_title}, вопрос ${q.position}: ${q.is_correct ? "верно" : q.answer ? "неверно" : "без ответа"}${q.topic ? ` · ${q.topic}` : ""}`}
                  className={`grid h-8 w-8 place-items-center rounded-lg text-xs font-semibold text-white ${q.is_correct ? "bg-emerald-500" : q.answer ? "bg-burgundy/80" : "bg-navy/30"}`}
                >
                  {q.position}
                </span>
              ))}
            </div>
          </>
        ) : (
          <ul className="mt-3 space-y-3">
            {clean ? <p className="text-sm text-muted">Ответы скрыты — решите заново и проверьте себя кнопкой «Показать ответ».</p> : null}
            {shown.map((q, i) => {
              const key = r.questions.indexOf(q);
              const open = !clean || revealed.has(key);
              return (
              <li key={i} className={`rounded-2xl border px-4 py-3 ${!open ? "border-navy/15" : q.is_correct ? "border-emerald-500/30" : "border-burgundy/30"}`}>
                <p className="text-xs text-muted">
                  {q.section_title} · вопрос {q.position} · {q.topic || "без темы"}
                  {open ? (
                    <>
                      {" "}·{" "}
                      <span className={q.is_correct ? "text-emerald-300" : "text-burgundy"}>{q.is_correct ? "верно" : q.answer ? "неверно" : "без ответа"}</span>
                    </>
                  ) : null}
                </p>
                {q.passage ? <MathText text={q.passage} className="mt-2 block text-sm text-muted" /> : null}
                {q.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={q.image} alt="" className="mt-2 max-h-56 rounded-lg" />
                ) : null}
                {q.stem ? <MathText text={q.stem} className="mt-2 block text-navy" /> : null}
                {q.kind === "choice" && q.options ? (
                  <ul className="mt-2 space-y-1 text-sm">
                    {q.options.map((o, k) => {
                      const L = LETTERS[k];
                      const right = L === q.correct_answer?.toUpperCase();
                      const mine = L === q.answer.toUpperCase();
                      return (
                        <li key={k} className={`flex gap-2 rounded-lg px-2 py-1 ${!open ? "" : right ? "bg-emerald-500/10" : mine ? "bg-burgundy/10" : ""}`}>
                          <span className="font-semibold">{L})</span>
                          <MathText text={o} className="text-navy" />
                          {!open ? null : right ? <span className="ml-auto text-xs text-emerald-300">верный</span> : mine ? <span className="ml-auto text-xs text-burgundy">ваш</span> : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : open ? (
                  <p className="mt-2 text-sm text-navy">
                    Ваш ответ: <span className="font-mono">{q.answer || "—"}</span> · верный: <span className="font-mono">{q.correct_answer}</span>
                  </p>
                ) : null}
                {clean ? (
                  <button
                    type="button"
                    className="mt-2 text-sm text-muted underline underline-offset-2 hover:text-navy"
                    onClick={() =>
                      setRevealed((prev) => {
                        const next = new Set(prev);
                        if (next.has(key)) next.delete(key);
                        else next.add(key);
                        return next;
                      })
                    }
                  >
                    {open ? "Скрыть ответ" : "Показать ответ"}
                  </button>
                ) : null}
              </li>
              );
            })}
            {!shown.length ? <p className="text-sm text-muted">Ошибок нет 🎉</p> : null}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * «Knowledge and Skills» как в Bluebook: разделы SAT (домены) с полосой из 7 делений, внутри — темы,
 * при нажатии — вопросы темы и ваши ответы. Сразу видно, что «страдает».
 */
function KnowledgeAndSkills({ r, weak }: { r: AttemptResult; weak: string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const sections = (["verbal", "math"] as const).filter((k) => r.topics.some((t) => t.section === k));
  return (
    <section className="sp-glass rounded-3xl border px-6 py-6">
      <h3 className="text-lg text-navy">Knowledge and Skills</h3>
      <p className="mt-1 text-sm text-muted">
        {weak.length ? `Над чем поработать: ${weak.slice(0, 3).join(", ")}.` : "Все темы — 80% и выше. Отлично!"} Нажмите на раздел — темы, вопросы и ваши ответы.
      </p>
      {sections.map((k) => {
        const domains = [...SAT_DOMAINS.filter((d) => d.section === k).map((d) => d.name), "Other"]
          .map((name) => {
            const topics = r.topics.filter((t) => t.section === k && domainOf(t.topic, k) === name);
            const correct = topics.reduce((s, t) => s + Number(t.correct), 0);
            const total = topics.reduce((s, t) => s + Number(t.total), 0);
            return { name, share: SAT_DOMAINS.find((d) => d.name === name)?.share, topics, correct, total, pct: pctOf(correct, total) };
          })
          .filter((d) => d.total > 0 || d.name !== "Other");
        return (
          <div key={k} className="mt-5">
            <p className="text-base font-semibold" style={{ color: SAT_COLORS[k] }}>
              {k === "math" ? "Math" : "Reading and Writing"}
            </p>
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              {domains.map((d) => {
                const key = `${k}:${d.name}`;
                const filled = d.total ? Math.max(1, Math.round((d.pct / 100) * 7)) : 0;
                const qs = r.questions.filter((q) => d.topics.some((t) => t.topic === q.topic));
                return (
                  <div key={key} className={`rounded-2xl border px-4 py-3 ${open === key ? "border-gold/60" : "border-navy/10"}`}>
                    <button type="button" className="w-full text-left" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} disabled={!d.total}>
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-navy">{d.name}</span>
                        <span className="shrink-0 whitespace-nowrap text-sm text-navy">{d.total ? `${d.correct}/${d.total} · ${d.pct}%` : "нет вопросов"}</span>
                      </span>
                      {d.share ? <span className="block text-xs text-muted">{d.share} экзамена</span> : null}
                      <span className="mt-2 flex gap-1" aria-hidden>
                        {Array.from({ length: 7 }, (_, i) => (
                          <span key={i} className="h-2 flex-1 rounded-sm" style={{ background: i < filled ? scaleColor(d.pct) : "rgba(100,116,139,0.18)" }} />
                        ))}
                      </span>
                    </button>
                    {open === key ? (
                      <div className="mt-3 space-y-2 border-t border-navy/10 pt-2 text-sm">
                        {d.topics.map((t) => (
                          <div key={t.topic}>
                            <p className="flex justify-between gap-2 text-navy">
                              <span>{t.topic}</span>
                              <span className="font-semibold" style={{ color: scaleColor(Number(t.pct)) }}>
                                {t.correct}/{t.total}
                              </span>
                            </p>
                            <ul className="mt-1 flex flex-wrap gap-1.5">
                              {qs
                                .filter((q) => q.topic === t.topic)
                                .map((q, i) => (
                                  <li
                                    key={i}
                                    title={`${q.section_title}, вопрос ${q.position}: ваш ответ ${q.answer || "—"}${r.review_open && q.correct_answer ? `, верный ${q.correct_answer}` : ""}`}
                                    className={`rounded-lg px-2 py-0.5 text-xs font-semibold text-white ${q.is_correct ? "bg-emerald-500" : q.answer ? "bg-burgundy/80" : "bg-navy/30"}`}
                                  >
                                    №{q.position}: {q.answer || "—"}
                                    {r.review_open && !q.is_correct && q.correct_answer ? ` → ${q.correct_answer}` : ""}
                                  </li>
                                ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <h3 className="mt-6 text-lg text-navy">Questions Overview</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm sm:min-w-[520px]">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1.5 pr-2 font-normal">№</th>
              <th className="hidden px-2 py-1.5 font-normal sm:table-cell">Модуль</th>
              <th className="px-2 py-1.5 font-normal">Тема</th>
              <th className="px-2 py-1.5 font-normal">Ваш ответ</th>
              {r.review_open ? <th className="px-2 py-1.5 font-normal">Верный</th> : null}
              <th className="px-2 py-1.5 font-normal" />
            </tr>
          </thead>
          <tbody>
            {r.questions.map((q, i) => (
              <tr key={i} className="border-t border-navy/10">
                <td className="py-1.5 pr-2 font-semibold text-navy">{q.position}</td>
                <td className="hidden px-2 py-1.5 text-muted sm:table-cell">{q.section_title}</td>
                <td className="px-2 py-1.5 text-navy">
                  {q.topic || "—"}
                  <span className="block text-xs text-muted sm:hidden">{q.section_title}</span>
                </td>
                <td className="px-2 py-1.5 font-mono text-navy">{q.answer || "—"}</td>
                {r.review_open ? <td className="px-2 py-1.5 font-mono text-emerald-700">{q.correct_answer}</td> : null}
                <td className="px-2 py-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${q.is_correct ? "bg-emerald-500/15 text-emerald-700" : q.answer ? "bg-burgundy/15 text-burgundy" : "bg-navy/10 text-muted"}`}>
                    {/* на телефоне — значок, чтобы таблица помещалась в экран */}
                    <span aria-hidden="true" className="sm:hidden">{q.is_correct ? "✓" : q.answer ? "✗" : "–"}</span>
                    <span className="sr-only whitespace-nowrap sm:not-sr-only">{q.is_correct ? "верно" : q.answer ? "неверно" : "без ответа"}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
