"use client";

import type { CareerEntrance } from "@/lib/types";
import type { CatalogPick } from "@/components/career/CareerCatalog";
import { hasHolland, suggestFields } from "@/lib/test-insight";

/** «Что подходит по тестам»: три сферы со специальностями и объяснением, почему. */
export function TestInsight({ entrance, chosen, onPick }: { entrance: CareerEntrance; chosen: string[]; onPick?: (pick: CatalogPick) => void }) {
  const fields = suggestFields(entrance);
  if (!fields.length) return null;
  const byHolland = hasHolland(entrance);
  return (
    <section aria-label="Что подходит по тестам" className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
      <h3 className="text-lg font-semibold text-navy">Что подходит по тестам</h3>
      <p className="mt-0.5 max-w-3xl text-sm text-muted">
        {byHolland
          ? "Сферы подобраны по интересам из Holland, тип MBTI уточняет выбор. Это подсказка для разговора, решает сам ученик."
          : "Баллов Holland пока нет, поэтому подбор примерный — только по типу MBTI. С баллами он станет точнее."}
      </p>
      <ol className="mt-4 space-y-3">
        {fields.map((f, i) => (
          <li key={f.cluster.id} className={`rounded-2xl border bg-field px-4 py-4 ${i === 0 ? "border-gold/60" : "border-white/10"}`}>
            <p className="text-base font-semibold text-navy">{f.cluster.name}</p>
            <p className="mt-0.5 text-xs text-gold">
              {f.why ? `${f.why}${f.mbti ? ` · близко к ${entrance.mbti.slice(0, 4)}` : ""}` : `Близко к ${entrance.mbti.slice(0, 4)}`}
            </p>
            <ul className="mt-3 grid gap-x-5 gap-y-2.5 sm:grid-cols-3">
              {f.specialties.map((s) => (
                <li key={s.name} className="text-sm">
                  <span className="min-w-0">
                    <span className="block text-navy">{s.name}</span>
                    <span className="block text-xs text-muted">{s.jobs}</span>
                  </span>
                  {chosen.includes(s.name) ? (
                    <span className="mt-1 block text-xs text-gold">✓ выбрано</span>
                  ) : onPick ? (
                    <button
                      type="button"
                      onClick={() => onPick({ cluster: f.cluster, specialty: s.name, confidence: "think" })}
                      aria-label={`Выбрать: ${s.name}`}
                      className="mt-1.5 rounded-full border border-white/15 px-2.5 py-1 text-xs text-navy transition hover:border-gold/60"
                    >
                      Выбрать
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
