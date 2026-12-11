"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { MathText } from "@/components/tests/MathText";
import { useSatTheme } from "@/lib/sat-theme";
import { fmtDeadline, hwSave, hwStart, hwSubmit, loadHwView, type HwView } from "@/lib/hw-site";
import { SAT_COLORS } from "@/lib/sat-colors";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

export default function HomeworkSolvePage({ params }: { params: Promise<{ assignmentId: string }> }) {
  const { assignmentId } = use(params);
  return (
    <RequireAuth role="student">
      <Solver assignmentId={assignmentId} />
    </RequireAuth>
  );
}

function Solver({ assignmentId }: { assignmentId: string }) {
  useSatTheme(true);
  const [view, setView] = useState<HwView | null>(null);
  const [attempt, setAttempt] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ score: number; max: number } | null>(null);
  const saving = useRef(0);
  const [pending, setPending] = useState(0);

  const load = useCallback(async () => {
    try {
      const v = await loadHwView(assignmentId);
      setView(v);
      setAttempt(v.attempt_id);
      // в решении — ответы текущей попытки; иначе — пусто (лучшая попытка показана отдельно)
      setAnswers(v.attempt_id ? Object.fromEntries(v.questions.filter((q) => q.my).map((q) => [q.id, q.my as string])) : {});
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, [assignmentId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const start = async () => {
    setBusy(true);
    try {
      const id = await hwStart(assignmentId);
      setAttempt(id);
      setAnswers({});
      setResult(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const answer = async (qid: string, value: string) => {
    if (!attempt) return;
    setAnswers((a) => ({ ...a, [qid]: value }));
    saving.current += 1;
    setPending(saving.current);
    try {
      await hwSave(attempt, qid, value);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      saving.current -= 1;
      setPending(saving.current);
    }
  };

  const submit = async () => {
    if (!attempt || !view) return;
    const left = view.questions.length - Object.values(answers).filter((v) => v.trim()).length;
    if (left && !window.confirm(`Без ответа: ${left}. Всё равно сдать?`)) return;
    setBusy(true);
    try {
      const r = await hwSubmit(attempt);
      setResult(r);
      setAttempt(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!view) {
    return <div className="mx-auto max-w-3xl px-4 py-10 text-muted">{error || "Загрузка…"}</div>;
  }

  const solving = Boolean(attempt);
  const open = !view.after_deadline;
  const bestPct = view.best && view.best.max ? Math.round((100 * Number(view.best.score)) / Number(view.best.max)) : null;
  const answered = Object.values(answers).filter((v) => v.trim()).length;
  const color = view.questions[0]?.section === "math" ? SAT_COLORS.math : SAT_COLORS.verbal;

  return (
    <div className="sp-rise mx-auto min-w-0 max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <Link href="/dashboard/homework" className="text-sm text-muted hover:text-navy">
        ← Домашние задания
      </Link>
      <div className="rounded-3xl border-l-4 bg-white/70 px-5 py-4" style={{ borderLeftColor: color }}>
        <p className="text-xs font-semibold uppercase tracking-[0.12em]" style={{ color }}>
          Домашка · {view.questions[0]?.section === "math" ? "Math" : "Verbal"}
        </p>
        <h2 className="mt-1 text-2xl font-light text-navy">{view.title}</h2>
        <p className="mt-1 text-sm text-muted">
          {open ? `Сдать до ${fmtDeadline(view.closes_at)}` : `Срок был ${fmtDeadline(view.closes_at)}`} · заданий {view.questions.length}
          {view.pass_pct ? ` · зачёт от ${view.pass_pct}%` : ""}
        </p>
        {view.best ? (
          <p className="mt-2 text-sm text-navy">
            Лучший результат: <span className="font-semibold">{Number(view.best.score)}/{Number(view.best.max)}</span> ({bestPct}%) · попыток: {view.tries}
          </p>
        ) : null}
      </div>

      {error ? <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</p> : null}
      {result ? (
        <p className="rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-navy" role="status">
          Сдано: {Number(result.score)}/{Number(result.max)}. {open ? "Можно перерешать до срока — в зачёт пойдёт лучшая попытка. Правильные ответы откроются после срока." : ""}
        </p>
      ) : null}

      {!solving && open ? (
        <Button type="button" onClick={() => void start()} disabled={busy}>
          {view.tries ? "Перерешать" : "Начать"}
        </Button>
      ) : null}
      {!open && !view.best ? <p className="text-sm text-muted">Срок прошёл — домашка не сдана.</p> : null}

      {solving || !open ? (
        <ol className="space-y-4">
          {view.questions.map((q) => {
            const my = solving ? (answers[q.id] ?? "") : (q.my ?? "");
            const review = !open && !solving;
            return (
              <li key={q.id} className="sp-glass rounded-2xl border px-4 py-4" aria-label={`Задание ${q.n}`}>
                <p className="flex items-center justify-between text-xs text-muted">
                  <span>Задание {q.n}</span>
                  {review ? (
                    <span className={q.correct ? "font-semibold text-emerald-600" : "font-semibold text-burgundy"}>{q.correct ? "верно" : `неверно · ответ: ${q.key}`}</span>
                  ) : null}
                </p>
                {q.passage ? <MathText text={q.passage} className="mt-2 block text-sm leading-relaxed text-navy/80" /> : null}
                {q.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- картинка задания хранится как data URL
                  <img src={q.image} alt="" className="mt-2 max-h-80 rounded-lg" />
                ) : null}
                <MathText text={q.stem} className="mt-2 block text-navy" />
                {q.kind === "choice" ? (
                  <div className="mt-3 grid gap-2">
                    {q.options.map((o, i) => {
                      const L = LETTERS[i];
                      const on = my === L;
                      const isKey = review && q.key?.trim().toUpperCase() === L;
                      return (
                        <button
                          key={L}
                          type="button"
                          disabled={!solving}
                          aria-pressed={on}
                          onClick={() => void answer(q.id, on ? "" : L)}
                          className={`flex items-start gap-3 rounded-xl border px-3 py-2 text-left text-sm transition ${
                            isKey ? "border-emerald-500 bg-emerald-500/10" : on ? "border-gold bg-gold/10" : "border-navy/15 hover:border-gold/60"
                          } disabled:cursor-default`}
                        >
                          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${on ? "border-gold bg-gold text-gold-ink" : "border-navy/30 text-navy"}`}>{L}</span>
                          <MathText text={o} className="text-navy" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <input
                    aria-label={`Ответ на задание ${q.n}`}
                    value={my}
                    disabled={!solving}
                    onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    onBlur={(e) => void answer(q.id, e.target.value)}
                    placeholder="Ваш ответ"
                    className="mt-3 w-48 rounded-xl border border-navy/20 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-gold"
                  />
                )}
              </li>
            );
          })}
        </ol>
      ) : null}

      {solving ? (
        <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-white/95 px-4 py-3 shadow-lg">
          <span className="text-sm text-navy">
            Отвечено {answered} из {view.questions.length}
            <span className="ml-2 text-xs text-muted">{pending ? "сохраняю…" : "ответы сохраняются сами"}</span>
          </span>
          <Button type="button" onClick={() => void submit()} disabled={busy || pending > 0}>
            {busy ? "Сдаю…" : "Сдать"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
