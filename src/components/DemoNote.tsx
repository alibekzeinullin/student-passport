import type { StudentProfile } from "@/lib/types";

/** Пометка у пробного ученика: родитель на консультации должен понимать, что это пример, а не чужие данные. */
export function DemoNote({ student }: { student: StudentProfile }) {
  if (!student.isDemo) return null;
  return (
    <p role="note" className="inline-flex flex-wrap items-center gap-x-2 rounded-full border border-gold/40 bg-gold/[0.08] px-4 py-1.5 text-sm text-navy">
      <span className="font-semibold text-gold">Пример</span>
      Ученик вымышленный, данные для показа
    </p>
  );
}
