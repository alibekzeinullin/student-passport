"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { createClient } from "@/lib/supabase/client";
import type { PracticeRow, TopicRow } from "@/lib/results";

/** Правка практиса учителем или куратором группы: название, тема, дата (migration-practice-edit.sql) */
export async function savePracticeEdit(id: string, title: string, topicId: string | null, date: string): Promise<void> {
  const { error } = await createClient().rpc("practice_edit", { p_practice: id, p_title: title, p_topic: topicId, p_date: date });
  if (error) throw new Error(error.message);
}

export async function unlockPractice(id: string): Promise<void> {
  const { error } = await createClient().rpc("practice_unlock", { p_practice: id });
  if (error) throw new Error(error.message);
}

export function PracticeEditDialog({
  practice,
  shownName,
  topics,
  onClose,
  onSaved,
}: {
  practice: PracticeRow;
  shownName: string;
  topics: TopicRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(shownName);
  const [topicId, setTopicId] = useState(practice.topic_id ?? "");
  const [date, setDate] = useState(practice.practice_date);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = "w-full rounded-xl border border-navy/15 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-gold";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(15,23,42,0.45)" }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Изменить практис"
        onClick={(e) => e.stopPropagation()}
        className="sp-rise w-full max-w-md rounded-3xl border border-navy/10 px-6 py-5 shadow-xl"
        style={{ background: "#ffffff", color: "#1f2a44" }}
      >
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-lg font-medium text-navy">Изменить практис</h3>
          <button type="button" onClick={onClose} className="text-2xl leading-none text-muted hover:text-navy" aria-label="Закрыть">
            ×
          </button>
        </div>
        <div className="mt-4 space-y-3">
          <label className="block text-xs text-muted">
            Название в таблице
            <input className={`mt-1 ${field}`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="Название практиса" />
          </label>
          <label className="block text-xs text-muted">
            Тема (для «Что перерешать» и статистики)
            <select className={`mt-1 ${field}`} value={topicId} onChange={(e) => setTopicId(e.target.value)} aria-label="Тема практиса">
              <option value="">— без темы —</option>
              {(["verbal", "math"] as const).map((sec) => (
                <optgroup key={sec} label={sec === "math" ? "Math" : "Verbal"}>
                  {topics
                    .filter((t) => t.section === sec)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block text-xs text-muted">
            Дата
            <input type="date" className={`mt-1 ${field}`} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Дата практиса" />
          </label>
        </div>
        <p className="mt-3 text-xs text-muted">
          Правка закрепляется: новые сдачи теста её не перезапишут. Результаты учеников не меняются.
        </p>
        {err ? (
          <p role="alert" className="mt-2 text-sm text-burgundy">
            {err}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          {practice.title_locked ? (
            <button type="button" disabled={busy} onClick={() => void run(() => unlockPractice(practice.id))} className="text-xs text-gold hover:underline">
              Вернуть как в тесте
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Отмена
            </Button>
            <Button type="button" disabled={busy || !title.trim()} onClick={() => void run(() => savePracticeEdit(practice.id, title.trim(), topicId || null, date))}>
              {busy ? "Сохраняю…" : "Сохранить"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
