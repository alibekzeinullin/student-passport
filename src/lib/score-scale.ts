/** 7 ступеней от ядовито-красного (критично мало) до зелёного (хорошо); p — проценты 0–100. Одинаково для учителя и ученика. */
export const SCALE = [
  { upTo: 15, color: "#ff1744", label: "< 15%" },
  { upTo: 30, color: "#ef4444", label: "15–29%" },
  { upTo: 45, color: "#f97316", label: "30–44%" },
  { upTo: 60, color: "#f59e0b", label: "45–59%" },
  { upTo: 75, color: "#eab308", label: "60–74%" },
  { upTo: 90, color: "#84cc16", label: "75–89%" },
  { upTo: 101, color: "#16a34a", label: "90–100%" },
];

export function scaleColor(p: number): string {
  return (SCALE.find((x) => p < x.upTo) ?? SCALE[SCALE.length - 1]).color;
}
