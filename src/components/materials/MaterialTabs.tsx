import Link from "next/link";
import type { ReactNode } from "react";

const TABS = [
  { href: "/admin/materials", label: "Уроки групп" },
  { href: "/admin/materials/base", label: "База уроков" },
  { href: "/admin/sat-homework", label: "Домашки" },
] as const;

/** Шапка раздела «Материалы» у сотрудников: три вкладки */
export function MaterialsShell({ active, children }: { active: (typeof TABS)[number]["href"]; children: ReactNode }) {
  return (
    <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
        <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Материалы</h2>
      </div>
      <nav aria-label="Раздел «Материалы»" className="flex gap-6 overflow-x-auto border-b border-navy/10">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === active ? "page" : undefined}
            className={`shrink-0 border-b-2 pb-2.5 pt-1 ${t.href === active ? "border-gold font-semibold text-navy" : "border-transparent text-muted hover:text-navy"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
