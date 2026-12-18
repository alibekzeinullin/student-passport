"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo, useRef } from "react";
import { fmtClass, parseRich, type Fmt } from "@/lib/rich";

export type Range = [number, number];

/** Сливает пересекающиеся отрезки. */
export function mergeRanges(list: Range[]): Range[] {
  const sorted = [...list].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

type Part = { start: number; end: number; math?: string; display?: boolean; tag?: boolean; fmt?: Fmt };

/**
 * Текст с формулами и выделением маркером — как Highlights в Bluebook.
 * Отрезки считаются по исходному тексту; формула выделяется целиком.
 * active: выделенный мышью фрагмент сразу становится жёлтым, нажатие на жёлтое снимает выделение.
 */
export function HighlightText({
  text,
  ranges,
  active,
  onChange,
  className = "",
}: {
  text: string;
  ranges: Range[];
  active: boolean;
  onChange: (next: Range[]) => void;
  className?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const justAdded = useRef(false);
  const parts = useMemo(() => {
    // теги <u>/<b>/<i> не рисуются, но позиции остаются по исходному тексту
    return parseRich(text).map((p): Part =>
      p.kind === "tag"
        ? { start: p.start, end: p.end, tag: true }
        : p.kind === "math"
          ? { start: p.start, end: p.end, math: p.tex, display: p.display, fmt: p.fmt }
          : { start: p.start, end: p.end, fmt: p.fmt },
    );
  }, [text]);

  // Режем куски по границам выделений
  const pieces = useMemo(() => {
    const cuts = new Set<number>();
    for (const [a, b] of ranges) {
      cuts.add(a);
      cuts.add(b);
    }
    const out: (Part & { on: boolean })[] = [];
    for (const p of parts) {
      if (p.tag) continue;
      if (p.math !== undefined) {
        out.push({ ...p, on: ranges.some(([a, b]) => a < p.end && b > p.start) });
        continue;
      }
      const inner = [...cuts].filter((c) => c > p.start && c < p.end).sort((x, y) => x - y);
      let from = p.start;
      for (const c of [...inner, p.end]) {
        out.push({ start: from, end: c, fmt: p.fmt, on: ranges.some(([a, b]) => a <= from && b >= c) });
        from = c;
      }
    }
    return out;
  }, [parts, ranges]);

  const offsetOf = (node: Node, offset: number, side: "start" | "end"): number | null => {
    const root = box.current;
    if (!root || !root.contains(node)) return null;
    let el: Element | null = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
    if (node.nodeType !== Node.TEXT_NODE && el && !el.closest("[data-off]")) {
      // граница между элементами: берём соседний кусок
      const child = (node as Element).childNodes[offset] as Element | undefined;
      const hit = child?.nodeType === Node.ELEMENT_NODE ? (child.closest("[data-off]") ?? child.querySelector("[data-off]")) : null;
      if (hit) return Number(hit.getAttribute("data-off"));
      return text.length;
    }
    el = el?.closest("[data-off]") ?? null;
    if (!el) return null;
    const off = Number(el.getAttribute("data-off"));
    const end = Number(el.getAttribute("data-end"));
    if (el.hasAttribute("data-math")) return side === "start" ? off : end;
    return node.nodeType === Node.TEXT_NODE ? Math.min(end, off + offset) : off;
  };

  const onMouseUp = () => {
    if (!active) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    const a = offsetOf(r.startContainer, r.startOffset, "start");
    const b = offsetOf(r.endContainer, r.endOffset, "end");
    if (a === null || b === null || b <= a) return;
    onChange(mergeRanges([...ranges, [a, b]]));
    sel.removeAllRanges();
    // после протягивания мышью браузер может прислать click — не снимаем только что сделанное выделение
    justAdded.current = true;
    window.setTimeout(() => (justAdded.current = false), 0);
  };

  const removeAt = (pos: number) => onChange(ranges.filter(([a, b]) => !(a <= pos && b > pos)));

  return (
    <span ref={box} onMouseUp={onMouseUp} className={`whitespace-pre-wrap ${active ? "cursor-text" : ""} ${className}`}>
      {pieces.map((p) => {
        const mark = [p.on ? "rounded-sm bg-[#fde68a] text-inherit" : "", p.fmt ? fmtClass(p.fmt) : ""].filter(Boolean).join(" ");
        const click = p.on && active ? () => !justAdded.current && removeAt(p.start) : undefined;
        return p.math !== undefined ? (
          <span
            key={p.start}
            data-off={p.start}
            data-end={p.end}
            data-math=""
            onClick={click}
            className={`${p.display ? "my-2 block text-center" : ""} ${mark}`}
            dangerouslySetInnerHTML={{ __html: katex.renderToString(p.math, { throwOnError: false, displayMode: p.display, trust: false, strict: "ignore" }) }}
          />
        ) : (
          <span key={p.start} data-off={p.start} data-end={p.end} data-hl={p.on ? "" : undefined} onClick={click} className={mark || undefined}>
            {text.slice(p.start, p.end)}
          </span>
        );
      })}
    </span>
  );
}
