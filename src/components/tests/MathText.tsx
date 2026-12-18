"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo } from "react";
import { fmtClass, parseRich } from "@/lib/rich";

/** Текст с формулами ($…$, $$…$$) и разметкой <u>, <b>, <i>. Переносы строк сохраняются. */
export function MathText({ text, className = "" }: { text: string; className?: string }) {
  const segs = useMemo(() => parseRich(text), [text]);
  return (
    <span className={`whitespace-pre-wrap ${className}`}>
      {segs.map((p) =>
        p.kind === "tag" ? null : p.kind === "math" ? (
          <span
            key={p.start}
            className={`${p.display ? "my-2 block text-center" : ""} ${fmtClass(p.fmt)}`}
            // KaTeX сам экранирует ввод; trust=false — без ссылок и команд
            dangerouslySetInnerHTML={{ __html: katex.renderToString(p.tex, { throwOnError: false, displayMode: p.display, trust: false, strict: "ignore" }) }}
          />
        ) : (
          <span key={p.start} className={fmtClass(p.fmt) || undefined}>
            {text.slice(p.start, p.end)}
          </span>
        ),
      )}
    </span>
  );
}
