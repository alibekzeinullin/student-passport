import Link from "next/link";

/** Ученик: «Уроки» (по датам) и «Все домашки» — один раздел «Материалы» */
export function StudentMaterialTabs({ active }: { active: "lessons" | "homework" }) {
  const cls = (on: boolean) => `rounded-full border px-4 py-2 text-sm ${on ? "border-gold bg-gold font-semibold text-gold-ink" : "border-navy/15 text-navy hover:border-gold"}`;
  return (
    <nav aria-label="Материалы" className="flex flex-wrap gap-2">
      <Link href="/dashboard/materials" aria-current={active === "lessons" ? "page" : undefined} className={cls(active === "lessons")}>
        Уроки
      </Link>
      <Link href="/dashboard/homework" aria-current={active === "homework" ? "page" : undefined} className={cls(active === "homework")}>
        Все домашки
      </Link>
    </nav>
  );
}
