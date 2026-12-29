"use client";

/**
 * Прогресс ученика к цели SAT.
 * ScoreScale — шкала 400–1600 с тремя точками: лучший мок, лучший официальный SAT, цель.
 * ScorePath — «путь»: все моки и официальные SAT по порядку, от старта до цели (для «Вся статистика»).
 */

const MIN = 400;
const MAX = 1600;

function pos(score: number): number {
  return Math.max(0, Math.min(100, ((score - MIN) / (MAX - MIN)) * 100));
}

type Mark = { key: string; score: number; text: string; className: string };

function LabelRow({ marks }: { marks: Mark[] }) {
  return (
    <div className="relative h-5">
      {marks.map((m) => (
        <span
          key={m.key}
          className={`absolute top-0 whitespace-nowrap text-xs tabular-nums ${m.className}`}
          // у края шкалы подпись прижимается к краю, чтобы не обрезалась
          style={pos(m.score) > 78 ? { right: 0 } : pos(m.score) < 22 ? { left: 0 } : { left: `${pos(m.score)}%`, transform: "translateX(-50%)" }}
        >
          {m.text}
        </span>
      ))}
    </div>
  );
}

export function ScoreScale({ bestMock, bestOfficial, target }: { bestMock: number | null; bestOfficial: number | null; target: number | null }) {
  if (bestMock === null && bestOfficial === null) return null;
  const reached = Math.max(bestMock ?? 0, bestOfficial ?? 0);
  const done = target ? reached >= target : false;
  // Сверху — лучший мок (и короткое «цель», если не мешает), снизу — официальный: подписи в разных рядах не пересекаются
  const top: Mark[] = [];
  if (bestMock !== null) top.push({ key: "mock", score: bestMock, text: `лучший мок ${bestMock}`, className: "font-semibold text-gold" });
  if (target && (bestMock === null || Math.abs(pos(target) - pos(bestMock)) >= 24)) top.push({ key: "target", score: target, text: "цель", className: "text-navy" });
  const bottom: Mark[] = bestOfficial !== null ? [{ key: "off", score: bestOfficial, text: `официальный ${bestOfficial}`, className: "font-semibold text-navy-soft" }] : [];

  return (
    <div className="mt-3" aria-label="Шкала SAT от 400 до 1600">
      <LabelRow marks={top} />
      <div className="relative my-1 h-2.5 rounded-full bg-navy/10">
        {bestMock !== null ? <div className="absolute inset-y-0 left-0 rounded-full bg-gold/45" style={{ width: `${pos(bestMock)}%` }} /> : null}
        {target ? (
          <div className="absolute -top-1.5 h-[22px] w-[3px] -translate-x-1/2 rounded-full bg-navy" style={{ left: `${pos(target)}%` }} title={`Цель ${target}`} />
        ) : null}
        {bestOfficial !== null ? (
          <div
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--background)] bg-navy-soft"
            style={{ left: `${pos(bestOfficial)}%` }}
            title={`Лучший официальный SAT: ${bestOfficial}`}
          />
        ) : null}
        {bestMock !== null ? (
          <div
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--background)] bg-gold"
            style={{ left: `${pos(bestMock)}%` }}
            title={`Лучший мок: ${bestMock}`}
          />
        ) : null}
      </div>
      <LabelRow marks={bottom} />
      <p className="mt-1 flex justify-between gap-2 text-[11px] text-muted">
        <span>400</span>
        {target ? (
          <span className={done ? "font-semibold text-emerald-600" : "text-navy"}>
            {done ? `цель ${target} достигнута` : `цель ${target} · осталось ${target - reached}`}
          </span>
        ) : null}
        <span>1600</span>
      </p>
    </div>
  );
}

export type PathPoint = { key: string; label: string; date: string | null; total: number; official: boolean };

/** Где писать балл у точки, чтобы его не перечёркивала линия: в «яме» — под точкой, на подъёме — левее, на спуске — правее. */
function scorePlace(points: PathPoint[], i: number): string {
  const v = points[i].total;
  const prev = points[i - 1]?.total ?? null;
  const next = points[i + 1]?.total ?? null;
  if ((prev !== null || next !== null) && (prev === null || prev > v) && (next === null || next > v)) return "top-3.5 left-1/2 -translate-x-1/2";
  if (prev !== null && next !== null && prev < v && next > v) return "bottom-3 right-0";
  if (prev !== null && next !== null && prev > v && next < v) return "bottom-3 left-0";
  return "bottom-3 left-1/2 -translate-x-1/2";
}

export function ScorePath({ points, target }: { points: PathPoint[]; target: number | null }) {
  if (!points.length) return null;
  const vals = points.map((p) => p.total).concat(target ? [target] : []);
  const lo = Math.max(MIN, Math.floor((Math.min(...vals) - 50) / 100) * 100);
  const hi = Math.min(MAX, Math.ceil((Math.max(...vals) + 50) / 100) * 100);
  const y = (v: number) => 100 - ((v - lo) / Math.max(1, hi - lo)) * 100; // % сверху
  const x = (i: number) => (points.length === 1 ? 50 : 8 + (i * 84) / (points.length - 1)); // % слева
  const first = points[0];
  const best = points.reduce((a, b) => (b.total > a.total ? b : a));
  const fmt = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) : "");

  return (
    <section className="mb-5 rounded-2xl border border-navy/10 px-4 py-4" aria-label="Путь к цели">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-base text-navy">Путь к цели</h4>
        <span className="flex flex-wrap gap-3 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-gold" /> мок
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-navy-soft" /> официальный SAT
          </span>
          {target ? (
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block w-4 border-t border-dashed border-navy" /> цель
            </span>
          ) : null}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted">
        старт {first.total} · лучший {best.total}
        {best.total > first.total ? ` (+${best.total - first.total})` : ""}
        {target ? (best.total >= target ? " · цель достигнута" : ` · до цели ${target - best.total}`) : ""}
      </p>

      {/* на узком экране у каждой точки остаётся место для подписи; если точек много — график листается вбок */}
      <div className="-mx-1 overflow-x-auto px-1">
      <div style={{ minWidth: points.length * 42 }}>
      <div className="pt-7">
      <div className="relative h-40">
        {target ? (
          <div className="absolute inset-x-0 border-t border-dashed border-navy/60" style={{ top: `${y(target)}%` }}>
            <span className="absolute -top-5 right-0 text-xs text-navy">цель {target}</span>
          </div>
        ) : null}
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            points={points.map((p, i) => `${x(i)},${y(p.total)}`).join(" ")}
            fill="none"
            stroke="var(--gold)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        </svg>
        {points.map((p, i) => (
          <div key={p.key} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(i)}%`, top: `${y(p.total)}%` }}>
            <span className={`absolute whitespace-nowrap text-xs font-semibold tabular-nums text-navy ${scorePlace(points, i)}`}>{p.total}</span>
            <span
              className={`block rounded-full border-2 border-[var(--background)] ${p.official ? "h-3.5 w-3.5 bg-navy-soft" : "h-3 w-3 bg-gold"}`}
              title={`${p.official ? "Официальный SAT" : p.label} · ${fmt(p.date)}: ${p.total}`}
            />
          </div>
        ))}
      </div>
      </div>
      <div className="relative mt-2 h-12 text-[11px] leading-4">
        {points.map((p, i) => {
          // «Mock 1 · BB 11» — в две строки
          const [name, ...rest] = p.official ? ["SAT"] : p.label.split(" · ");
          return (
            <div
              key={p.key}
              className="absolute -translate-x-1/2 text-center"
              style={{ left: `${x(i)}%`, width: `${Math.min(30, 84 / Math.max(1, points.length - 1))}%` }}
              title={p.official ? "Официальный SAT" : p.label}
            >
              <p className={`truncate ${p.official ? "font-semibold text-navy-soft" : "text-navy"}`}>{name}</p>
              {rest.length ? <p className="truncate text-muted">{rest.join(" · ")}</p> : null}
              <p className="truncate text-muted" title={fmt(p.date)}>{p.date ? `${p.date.slice(8, 10)}.${p.date.slice(5, 7)}` : ""}</p>
            </div>
          );
        })}
      </div>
      </div>
      </div>
    </section>
  );
}
