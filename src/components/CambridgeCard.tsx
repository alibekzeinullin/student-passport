"use client";

import { useState } from "react";
import type { CambridgeAttempt, TestScores } from "@/lib/types";
import { TermLabel } from "@/components/ui/TermHint";

const MAX = 25;

function monthLabel(iso: string, withDay: boolean): string {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ru-RU", withDay ? { day: "numeric", month: "long", year: "numeric" } : { month: "long", year: "numeric" });
}

/** Сдачи по порядку; если сдач нет, а балл есть — показываем его как 1-ю сдачу без даты. */
export function cambridgeAttempts(scores: TestScores): CambridgeAttempt[] {
  const list = [...(scores.cambridgeAttempts ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  if (list.length === 0 && typeof scores.cambridgeTest === "number") {
    return [{ id: "legacy", date: "", score: scores.cambridgeTest }];
  }
  return list;
}

function plural(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "балл";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "балла";
  return "баллов";
}

/** Cambridge Test: сдачи с датами и приростом, цель, «до цели осталось». */
export function CambridgeCard({
  scores,
  editable = false,
  onChange,
}: {
  scores: TestScores;
  editable?: boolean;
  onChange?: (scores: TestScores) => void;
}) {
  const attempts = cambridgeAttempts(scores);
  const target = scores.cambridgeTestTarget;
  const last = attempts.at(-1)?.score ?? null;
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [score, setScore] = useState("");
  const [error, setError] = useState("");

  const save = (list: CambridgeAttempt[], nextTarget = target) => {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    onChange?.({
      ...scores,
      cambridgeAttempts: sorted,
      cambridgeTest: sorted.at(-1)?.score ?? null,
      cambridgeTestTarget: nextTarget,
    });
  };

  const stored = (scores.cambridgeAttempts ?? []).length > 0 ? scores.cambridgeAttempts ?? [] : attempts.filter((a) => a.id !== "legacy");

  const openForm = (a?: CambridgeAttempt) => {
    setError("");
    if (a) {
      setEditId(a.id);
      setDate(a.date || new Date().toISOString().slice(0, 10));
      setScore(String(a.score));
    } else {
      setEditId(null);
      setDate(new Date().toISOString().slice(0, 10));
      setScore("");
    }
    setAdding(true);
  };

  const submit = () => {
    const n = Number(score.replace(",", "."));
    if (!date) return setError("Укажите дату");
    if (!Number.isFinite(n) || n < 0 || n > MAX) return setError(`Балл от 0 до ${MAX}`);
    const base = editId === "legacy" ? [] : stored;
    const entry: CambridgeAttempt = { id: editId && editId !== "legacy" ? editId : `cam-${Date.now().toString(36)}`, date, score: n };
    save(editId && editId !== "legacy" ? base.map((a) => (a.id === editId ? entry : a)) : [...base, entry]);
    setAdding(false);
  };

  const remove = (id: string) => {
    if (id === "legacy") onChange?.({ ...scores, cambridgeTest: null, cambridgeAttempts: [] });
    else save(stored.filter((a) => a.id !== id));
    setAdding(false);
  };

  const left = target !== null && last !== null ? Math.max(0, target - last) : null;

  return (
    <div className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-navy">
            <TermLabel term="Cambridge Test">Cambridge Test</TermLabel>
          </h3>
          <p className="mt-0.5 text-sm text-muted">Тест по английскому · {MAX} вопросов</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">Цель</span>
          {editable ? (
            <input
              type="number"
              min={0}
              max={MAX}
              defaultValue={target ?? ""}
              onBlur={(e) => {
                const v = e.target.value === "" ? null : Number(e.target.value);
                if (v !== target) save(stored, v);
              }}
              aria-label="Цель Cambridge"
              className="w-20 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-center text-sm font-semibold text-gold"
            />
          ) : (
            <span className="rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-sm font-semibold text-gold">
              {target ?? "—"} / {MAX}
            </span>
          )}
          {editable ? (
            <button
              type="button"
              onClick={() => openForm()}
              className="rounded-xl bg-burgundy-deep px-4 py-2 text-sm font-semibold text-navy transition hover:brightness-110"
            >
              + Новая сдача
            </button>
          ) : null}
        </div>
      </div>

      {attempts.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Результатов пока нет.</p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {attempts.map((a, i) => {
            const prev = i > 0 ? attempts[i - 1].score : null;
            const delta = prev === null ? null : a.score - prev;
            const isLast = i === attempts.length - 1 && attempts.length > 1;
            return (
              <li
                key={a.id}
                className={`rounded-2xl border bg-field px-5 py-4 ${isLast ? "border-gold/70" : "border-white/10"}`}
              >
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">
                    {i + 1}-я сдача{i === 0 ? " · при поступлении" : ""}
                  </p>
                  {delta !== null && delta !== 0 ? (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${delta > 0 ? "bg-emerald-400/15 text-emerald-300" : "bg-burgundy/15 text-burgundy"}`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  ) : null}
                </div>
                <p className={`mt-2 text-4xl font-bold leading-none ${isLast ? "text-gold" : "text-navy"}`}>
                  {a.score}
                  <span className="text-lg font-semibold text-muted"> / {MAX}</span>
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-sm text-muted">{a.date ? monthLabel(a.date, i > 0) : "дата не указана"}</p>
                  {editable ? (
                    <button type="button" onClick={() => openForm(a)} className="text-xs text-muted hover:text-navy hover:underline">
                      Изменить
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {adding && editable ? (
        <div className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 bg-field p-4">
          <label className="text-xs text-muted">
            Дата
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 block rounded-lg border border-white/10 bg-surface px-2 py-1.5 text-sm text-navy"
            />
          </label>
          <label className="text-xs text-muted">
            Балл из {MAX}
            <input
              type="number"
              min={0}
              max={MAX}
              value={score}
              onChange={(e) => setScore(e.target.value)}
              className="mt-1 block w-24 rounded-lg border border-white/10 bg-surface px-2 py-1.5 text-sm text-navy"
            />
          </label>
          <button type="button" onClick={submit} className="rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-gold-ink">
            Сохранить
          </button>
          <button type="button" onClick={() => setAdding(false)} className="px-2 py-2 text-sm text-muted hover:text-navy">
            Отмена
          </button>
          {editId ? (
            <button type="button" onClick={() => remove(editId)} className="ml-auto px-2 py-2 text-sm text-burgundy hover:underline">
              Удалить сдачу
            </button>
          ) : null}
          {error ? <p className="w-full text-sm text-burgundy">{error}</p> : null}
        </div>
      ) : null}

      {last !== null && target !== null ? (
        <div className="mt-4 flex items-center gap-3">
          <div className="relative h-2 flex-1 rounded-full bg-white/10">
            <div className="absolute inset-y-0 left-0 rounded-full bg-gold" style={{ width: `${Math.min(100, (last / MAX) * 100)}%` }} />
            <div className="absolute -top-1 h-4 w-0.5 bg-navy" style={{ left: `${Math.min(100, (target / MAX) * 100)}%` }} aria-hidden />
          </div>
          <span className="whitespace-nowrap text-sm text-muted">
            {left === 0 ? "цель достигнута" : `до цели осталось ${left} ${plural(left ?? 0)}`}
          </span>
        </div>
      ) : null}
    </div>
  );
}
