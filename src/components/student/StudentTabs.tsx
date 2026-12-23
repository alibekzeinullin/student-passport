"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { parseTab, STUDENT_TABS, tabOfAnchor, type StudentTab } from "@/lib/student-tabs";

/** Открытая вкладка из адреса; старые ссылки с якорем (#sec-books, #essays) сами открывают нужную. */
export function useStudentTab(allowed: StudentTab[]): StudentTab {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const raw = parseTab(params.get("tab"));
  const tab = raw && allowed.includes(raw) ? raw : "overview";

  useEffect(() => {
    const hash = window.location.hash;
    const target = tabOfAnchor(hash);
    if (!target) return;
    if (!raw && target !== "overview") {
      router.replace(`${pathname}?tab=${target}${hash}`, { scroll: false });
      return;
    }
    // блоки вкладки догружаются — ждём нужный и прокручиваем к нему
    let tries = 0;
    const timer = window.setInterval(() => {
      const el = document.getElementById(hash.slice(1));
      if (el && el.offsetParent !== null) el.scrollIntoView({ block: "start" });
      if ((el && el.offsetParent !== null) || ++tries > 25) window.clearInterval(timer);
    }, 120);
    return () => window.clearInterval(timer);
  }, [raw, pathname, router, params]);

  return tab;
}

export function StudentTabsNav({ tab, allowed, marks }: { tab: StudentTab; allowed: StudentTab[]; marks?: Partial<Record<StudentTab, number>> }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Вкладки ученика"
      className="sticky top-0 z-30 -mx-4 overflow-x-auto border-b border-white/10 bg-background/90 px-4 backdrop-blur-md [scrollbar-width:none] print:hidden sm:mx-0 sm:rounded-2xl sm:border sm:px-2"
    >
      <ul className="flex min-w-max gap-1">
        {STUDENT_TABS.filter((t) => allowed.includes(t.id)).map((t) => {
          const n = marks?.[t.id] ?? 0;
          return (
            <li key={t.id}>
              <Link
                href={`${pathname}?tab=${t.id}`}
                scroll={false}
                aria-current={t.id === tab ? "page" : undefined}
                className={`flex min-h-11 items-center gap-1.5 border-b-2 px-3.5 text-sm transition ${
                  t.id === tab ? "border-gold font-semibold text-navy" : "border-transparent text-muted hover:text-navy"
                }`}
              >
                {t.label}
                {n > 0 ? (
                  <span className="grid min-w-5 place-items-center rounded-full bg-burgundy-deep px-1.5 text-[11px] font-semibold leading-5 text-navy" title="Ждёт вашего подтверждения">
                    {n}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
