import { SCALE, scaleColor } from "@/lib/score-scale";

/** Плашка с процентом/счётом; цвет — по шкале из 7 ступеней. */
export function ScoreChip({ p, children, title }: { p: number; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-block min-w-[2.4rem] rounded px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums text-white" style={{ background: scaleColor(p) }}>
      {children}
    </span>
  );
}

export function ScaleLegend() {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[11px]">
      {SCALE.map((x) => (
        <span key={x.label} className="rounded px-1.5 py-0.5 text-white" style={{ background: x.color }}>
          {x.label}
        </span>
      ))}
    </span>
  );
}
