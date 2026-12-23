import Link from "next/link";

/** «Отчёты»: родителям (по каждому ученику) и сводка по всей группе. */
export function ReportsSwitch({ current }: { current: "parents" | "summary" }) {
  const items = [
    { id: "parents", href: "/admin/reports", label: "Родителям" },
    { id: "summary", href: "/admin/summary", label: "Сводка по группе" },
  ] as const;
  return (
    <nav aria-label="Отчёты" className="flex w-fit gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1 text-sm print:hidden">
      {items.map((i) => (
        <Link
          key={i.id}
          href={i.href}
          aria-current={i.id === current ? "page" : undefined}
          className={`rounded-full px-4 py-2 transition ${i.id === current ? "bg-gold font-semibold text-gold-ink" : "text-muted hover:text-navy"}`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
