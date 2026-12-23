"use client";

import { useMemo, useState } from "react";
import {
  CAREER_CATALOG,
  clusterFit,
  hollandMatch,
  type CatalogCluster,
  type CatalogSpecialty,
  type HollandLetter,
} from "@/lib/career-catalog";
import type { CareerConfidence } from "@/lib/types";

export interface CatalogPick {
  cluster: CatalogCluster | null;
  specialty: string;
  confidence: CareerConfidence;
}

/** Каталог направлений: слева направления, справа специальности; подходящие по Holland — первыми. */
export function CareerCatalog({
  top,
  onPick,
  onClose,
}: {
  top: HollandLetter[];
  onPick: (pick: CatalogPick) => void;
  onClose: () => void;
}) {
  const clusters = useMemo(() => {
    if (top.length === 0) return CAREER_CATALOG;
    return [...CAREER_CATALOG].sort((a, b) => clusterFit(b, top) - clusterFit(a, top));
  }, [top]);
  const [active, setActive] = useState(clusters[0].id);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<{ cluster: CatalogCluster | null; spec: string } | null>(null);
  const [own, setOwn] = useState("");

  const cluster = clusters.find((c) => c.id === active) ?? clusters[0];
  const q = query.trim().toLowerCase();

  const list: { cluster: CatalogCluster; spec: CatalogSpecialty }[] = useMemo(() => {
    const items = q
      ? CAREER_CATALOG.flatMap((c) =>
          c.specialties
            .filter((s) => `${s.name} ${s.jobs} ${c.name}`.toLowerCase().includes(q))
            .map((spec) => ({ cluster: c, spec })),
        )
      : cluster.specialties.map((spec) => ({ cluster, spec }));
    return [...items].sort((a, b) => Number(hollandMatch(b.spec.code, top)) - Number(hollandMatch(a.spec.code, top)));
  }, [q, cluster, top]);

  const fitCount = cluster.specialties.filter((s) => hollandMatch(s.code, top)).length;

  return (
    <div className="rounded-2xl border border-white/10 bg-surface p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h4 className="text-base font-semibold text-navy">Каталог направлений</h4>
          <p className="mt-0.5 text-sm text-muted">
            {CAREER_CATALOG.length} направлений
            {top.length > 0 ? (
              <>
                {" "}
                · ваш Holland Code <span className="font-semibold text-gold">{top.join("")}</span> — подходящие подсвечены
              </>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск профессии"
            aria-label="Поиск профессии"
            className="w-full rounded-xl border border-white/10 bg-field px-3 py-2 text-sm text-navy outline-none focus:border-gold/60 sm:w-64"
          />
          <button type="button" onClick={onClose} className="rounded-full px-3 py-2 text-sm text-muted hover:text-navy">
            Закрыть
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
        <ul className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible" aria-label="Направления">
          {clusters.map((c) => (
            <li key={c.id} className="shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActive(c.id);
                  setQuery("");
                }}
                aria-pressed={!q && c.id === cluster.id}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition ${
                  !q && c.id === cluster.id ? "bg-burgundy-deep font-medium text-navy" : "text-muted hover:bg-white/5 hover:text-navy"
                }`}
              >
                <span>{c.name}</span>
                <span className="text-xs opacity-70">{c.specialties.length}</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h5 className="text-base font-semibold text-navy">{q ? `Поиск: «${query.trim()}»` : cluster.name}</h5>
            <span className="text-xs text-muted">
              {q ? `${list.length} найдено` : `${cluster.specialties.length} специальностей${fitCount ? ` · подходят вам: ${fitCount}` : ""}`}
            </span>
          </div>
          {list.length === 0 ? <p className="text-sm text-muted">Ничего не нашлось — впишите свою специальность ниже.</p> : null}
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {list.map(({ cluster: c, spec }) => {
              const fit = hollandMatch(spec.code, top);
              const isChosen = chosen?.spec === spec.name && chosen.cluster?.id === c.id;
              return (
                <li key={`${c.id}-${spec.name}`}>
                  <button
                    type="button"
                    onClick={() => setChosen({ cluster: c, spec: spec.name })}
                    aria-pressed={isChosen}
                    className={`flex h-full w-full flex-col gap-1.5 rounded-xl border bg-field px-3 py-2.5 text-left transition hover:border-gold/60 ${
                      isChosen ? "border-gold ring-1 ring-gold" : fit ? "border-gold/40" : "border-white/10"
                    }`}
                  >
                    <span className="hyphens-auto break-words text-sm font-semibold leading-snug text-navy" lang="ru">{spec.name}</span>
                    <span className="text-xs leading-snug text-muted">
                      {q ? `${c.name} · ` : ""}
                      {spec.jobs}
                    </span>
                    <span className="mt-auto flex flex-wrap gap-1.5 pt-0.5">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-wider ${
                          fit ? "bg-gold/15 text-gold" : "bg-white/[0.06] text-muted"
                        }`}
                      >
                        {spec.code}
                        {fit ? " · подходит" : ""}
                      </span>
                      {spec.future ? (
                        <span className="rounded-md bg-burgundy/15 px-1.5 py-0.5 text-[11px] font-medium text-[#f0a7b4]">
                          профессия будущего
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              value={own}
              onChange={(e) => {
                setOwn(e.target.value);
                if (e.target.value.trim()) setChosen({ cluster: q ? null : cluster, spec: e.target.value.trim() });
              }}
              placeholder="Или впишите свою специальность"
              aria-label="Своя специальность"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-field px-3 py-2 text-sm text-navy outline-none focus:border-gold/60"
            />
          </div>

          {chosen ? (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-gold/40 bg-gold/[0.06] p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-navy">
                <span className="text-muted">Выбрано:</span> {chosen.cluster ? `${chosen.cluster.name} — ` : ""}
                <span className="font-semibold">{chosen.spec}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onPick({ cluster: chosen.cluster, specialty: chosen.spec, confidence: "sure" })}
                  className="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-gold-ink"
                >
                  Точно хочу
                </button>
                <button
                  type="button"
                  onClick={() => onPick({ cluster: chosen.cluster, specialty: chosen.spec, confidence: "think" })}
                  className="rounded-full border border-white/20 px-4 py-2 text-sm text-navy hover:border-gold/60"
                >
                  Пока думаю
                </button>
              </div>
            </div>
          ) : null}
          <p className="mt-3 text-xs text-muted">
            Первая версия каталога. Коды Holland и метка «профессия будущего» — ориентир для выбора, а не результат теста.
          </p>
        </div>
      </div>
    </div>
  );
}
