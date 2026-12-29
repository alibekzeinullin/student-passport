"use client";

import { useState } from "react";
import Link from "next/link";
import { fmtDay } from "@/lib/lessons";
import {
  pctTone,
  SECTION_LABELS,
  weakTopics,
  type ResultsData,
  type TopicScore,
} from "@/lib/results";

const TONE_BAR = {
  low: "bg-burgundy/80",
  mid: "bg-gold",
  high: "bg-emerald-500",
} as const;
const TONE_CARD = {
  low: "bg-burgundy/[0.07] border-burgundy/30",
  mid: "bg-gold/[0.08] border-gold/30",
  high: "bg-emerald-500/[0.07] border-emerald-500/25",
} as const;

/** «Что перерешать»: темы практисов от самой слабой, с историей по нажатию. */
export function Redo({
  practices,
  results,
  limit,
}: {
  practices: TopicScore[];
  results: ResultsData | null;
  /** сколько тем показать; остальные — на отдельной странице */
  limit?: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const all = weakTopics(practices);
  const weak = limit ? all.slice(0, limit) : all;
  const urlOf = (topicId: string | null) =>
    topicId
      ? (results?.topics.find((t) => t.id === topicId)?.practice_url ?? "")
      : "";

  return (
    <section className="sp-glass rounded-3xl border px-5 py-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-lg text-navy">Что перерешать</h3>
        {limit && all.length > limit ? (
          <Link href="/dashboard/redo" className="text-sm text-gold hover:underline">
            Все темы ({all.length}) →
          </Link>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted">
        {limit
          ? "Самые слабые темы ваших практисов."
          : "Все темы ваших практисов — от самой слабой."}{" "}
        Нажмите на тему, чтобы увидеть историю.
      </p>
      {weak.length ? (
        <ul className="mt-3 space-y-2">
          {weak.map((w) => {
            const key = w.topicId ?? w.name;
            const isOpen = open === key;
            const history = practices.filter(
              (p) => (p.topicId ?? p.name) === key,
            );
            const url = urlOf(w.topicId);
            const tone = pctTone(w.pct);
            return (
              <li key={key} className={`rounded-2xl border ${TONE_CARD[tone]}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : key)}
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-left sm:flex-nowrap"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-navy">
                      {w.name}
                    </span>
                    <span className="block text-xs text-muted">
                      {w.section ? SECTION_LABELS[w.section] : "Практис"} ·{" "}
                      {w.pct < 50
                        ? "приоритет: перерешать на этой неделе"
                        : w.pct < 80
                          ? "повторить в течение 2 недель"
                          : "можно не трогать"}
                    </span>
                  </span>
                  {/* на телефоне полоска — отдельной строкой снизу */}
                  <span className="order-last h-1.5 w-full rounded-full bg-navy/10 sm:order-none sm:w-20">
                    <span
                      className={`block h-1.5 rounded-full ${TONE_BAR[tone]}`}
                      style={{ width: `${w.pct}%` }}
                    />
                  </span>
                  <span className="w-11 text-right text-sm font-semibold text-navy">
                    {w.pct}%
                  </span>
                  <span
                    aria-hidden
                    className={`text-[10px] text-muted ${isOpen ? "rotate-180" : ""}`}
                  >
                    ▼
                  </span>
                </button>
                {isOpen ? (
                  <div className="border-t border-navy/10 px-4 py-3">
                    <ul className="space-y-1 text-sm">
                      {history.map((h) => (
                        <li
                          key={h.practiceId}
                          className="flex justify-between gap-3 text-navy"
                        >
                          <span>
                            {fmtDay(h.date)}
                            {h.attempts > 1 ? (
                              <span className="text-muted">
                                {" "}
                                · попыток: {h.attempts}
                              </span>
                            ) : null}
                          </span>
                          <span className="font-semibold">{h.pct}%</span>
                        </li>
                      ))}
                    </ul>
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 inline-flex rounded-full bg-gold px-4 py-2 text-sm font-semibold text-gold-ink hover:opacity-90"
                      >
                        Практис по теме →
                      </a>
                    ) : (
                      <p className="mt-3 text-xs text-muted">
                        Материалы для практиса по этой теме учитель добавит
                        позже.
                      </p>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">
          Появится после первых практисов.
        </p>
      )}
    </section>
  );
}
