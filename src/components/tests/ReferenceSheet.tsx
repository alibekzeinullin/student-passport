"use client";

import { MathText } from "@/components/tests/MathText";

/** Справочник формул для модулей Math — как «Reference Sheet» в Bluebook. */
const ITEMS: [string, string][] = [
  ["Circle", "$A = \\pi r^2$, $\\quad C = 2\\pi r$"],
  ["Rectangle", "$A = \\ell w$"],
  ["Triangle", "$A = \\tfrac{1}{2} b h$"],
  ["Pythagorean theorem", "$c^2 = a^2 + b^2$"],
  ["30°–60°–90° triangle", "sides $x$, $x\\sqrt{3}$, $2x$"],
  ["45°–45°–90° triangle", "sides $s$, $s$, $s\\sqrt{2}$"],
  ["Rectangular prism", "$V = \\ell w h$"],
  ["Cylinder", "$V = \\pi r^2 h$"],
  ["Sphere", "$V = \\tfrac{4}{3}\\pi r^3$"],
  ["Cone", "$V = \\tfrac{1}{3}\\pi r^2 h$"],
  ["Pyramid", "$V = \\tfrac{1}{3} \\ell w h$"],
];

export function ReferenceSheet({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Reference sheet"
      className="absolute right-3 top-3 z-30 flex max-h-[calc(100%-1.5rem)] w-[min(92vw,24rem)] flex-col overflow-hidden rounded-2xl border border-navy/15 bg-white shadow-2xl"
    >
      <div className="flex items-center justify-between bg-navy px-4 py-2.5 text-white">
        <span className="text-sm font-semibold">Reference Sheet</span>
        <button type="button" onClick={onClose} className="text-sm text-white/80 hover:text-white" aria-label="Close reference sheet">
          ✕
        </button>
      </div>
      <div className="space-y-2.5 overflow-y-auto px-4 py-3 text-sm text-navy">
        {ITEMS.map(([name, f]) => (
          <div key={name} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-navy/5 pb-2">
            <span className="text-muted">{name}</span>
            <MathText text={f} />
          </div>
        ))}
        <p className="pt-1 text-muted">
          The number of degrees of arc in a circle is 360. The number of radians of arc in a circle is <MathText text="$2\pi$" />. The sum of the measures in degrees of the angles of a triangle is 180.
        </p>
        <p className="text-muted">
          <MathText text="$r$" /> radius, <MathText text="$\ell$" /> length, <MathText text="$w$" /> width,{" "}
          <MathText text="$h$" /> height, <MathText text="$b$" /> base.
        </p>
      </div>
    </div>
  );
}

/** Правила ввода открытого ответа — коротко, как «Student-produced response directions» в Bluebook. */
export function SprRules() {
  return (
    <ul className="list-disc space-y-1 pl-5">
      <li>If you find more than one correct answer, enter only one.</li>
      <li>Up to 5 characters for a positive answer, 6 for a negative one (including the − sign).</li>
      <li>A fraction that doesn&apos;t fit — enter its decimal. A long decimal — truncate or round at the fourth digit.</li>
      <li>
        Mixed number <MathText text="$3\tfrac{1}{2}$" /> → enter <code>7/2</code> or <code>3.5</code>, not <code>3 1/2</code>.
      </li>
      <li>No symbols: no %, comma, or $.</li>
    </ul>
  );
}

/** Подсказка рядом с открытым вопросом: правила и примеры (что засчитают, что нет). */
export function SprDirections() {
  const rows: [string, string[], string[]][] = [
    ["3.5", ["3.5", "3.50", "7/2"], ["31/2", "3 1/2"]],
    ["$\tfrac{2}{3}$", ["2/3", ".6666", ".6667", "0.666", "0.667"], ["0.66", ".66", "0.67", ".67"]],
    ["$-\tfrac{1}{3}$", ["-1/3", "-.3333", "-0.333"], ["-.33", "-0.33"]],
  ];
  return (
    <div className="text-sm leading-relaxed text-navy">
      <p className="text-base font-semibold">Student-produced response directions</p>
      <div className="mt-2">
        <SprRules />
      </div>
      <table className="mt-4 w-full border-collapse text-center text-xs">
        <thead>
          <tr className="bg-navy/[0.05]">
            <th className="border border-navy/15 px-2 py-1.5 font-semibold">Answer</th>
            <th className="border border-navy/15 px-2 py-1.5 font-semibold">Acceptable</th>
            <th className="border border-navy/15 px-2 py-1.5 font-semibold">Not acceptable</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([a, ok, bad]) => (
            <tr key={a}>
              <td className="border border-navy/15 px-2 py-1.5 text-sm">
                <MathText text={a} />
              </td>
              <td className="border border-navy/15 px-2 py-1.5 font-mono">{ok.join("   ")}</td>
              <td className="border border-navy/15 px-2 py-1.5 font-mono text-burgundy">{bad.join("   ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Инструкция к модулю — как «Directions» в Bluebook. */
export function Directions({ section, onClose }: { section: "verbal" | "math"; onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Directions"
      className="absolute left-3 top-3 z-30 w-[min(92vw,34rem)] rounded-2xl border border-navy/15 bg-white p-5 text-sm leading-relaxed text-navy shadow-2xl"
    >
      {section === "verbal" ? (
        <>
          <p>The questions in this section address a number of important reading and writing skills. Each question includes one or more passages, which may include a table or graph.</p>
          <p className="mt-2">Read each passage and question carefully, and then choose the best answer to the question based on the passage(s). All questions in this section are multiple-choice with four answer choices. Each question has a single best answer.</p>
        </>
      ) : (
        <>
          <p>The questions in this section address a number of important math skills. Use of a calculator is permitted for all questions. A reference sheet, calculator, and these directions can be accessed throughout the test.</p>
          <p className="mt-2">Unless otherwise indicated: all variables and expressions represent real numbers, figures provided are drawn to scale, all figures lie in a plane.</p>
          <p className="mt-2 font-semibold">Multiple-choice questions</p>
          <p>Choose the one correct answer.</p>
          <p className="mt-2 font-semibold">Student-produced response questions</p>
          <SprRules />
        </>
      )}
      <div className="mt-4 text-right">
        <button type="button" onClick={onClose} className="rounded-full bg-navy px-5 py-1.5 font-semibold text-white">
          Close
        </button>
      </div>
    </div>
  );
}
