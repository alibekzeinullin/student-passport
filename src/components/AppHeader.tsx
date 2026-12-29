"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/Button";
import { canManageRoster, canOpenGroups, canRunExtra, homeForRole, isHead, STAFF_ROLE_LABELS, type StaffRole } from "@/lib/staff";
import type { AuthUser } from "@/lib/types";
import { setThemeUser, useSatTheme, useSatThemeReady } from "@/lib/sat-theme";
import { inSatSection, rememberSection, SAT_MAIN } from "@/lib/admin-section";

/** Основные разделы ментора (кроме «Ученики» и «Посещаемость»). */
const ADMIN_EXTRA_MAIN: { href: string; label: string }[] = [
  { href: "/admin/homework", label: "Домашка" },
  { href: "/admin/essays", label: "Эссе" },
  { href: "/admin/reports", label: "Отчёты" },
];

/** Реже нужные разделы — под «Ещё». */
const ADMIN_MORE: { href: string; label: string; show?: (u: AuthUser) => boolean; mentoringOnly?: boolean }[] = [
  { href: "/admin/books", label: "Книги", mentoringOnly: true },
  { href: "/admin/notes", label: "Мои заметки", mentoringOnly: true },
  { href: "/admin/demo", label: "Пример для родителей", mentoringOnly: true },
  { href: "/admin/team", label: "Команда", show: isHead },
  { href: "/admin/tasks", label: "Задачи" },
  { href: "/admin/accounts", label: "Аккаунты" },
  { href: "/admin/plan", label: "План года", mentoringOnly: true },
  { href: "/admin/links", label: "Полезные ссылки", mentoringOnly: true },
  { href: "/admin/templates", label: "Шаблоны встреч", mentoringOnly: true },
  { href: "/admin/activity", label: "История", mentoringOnly: true },
  { href: "/admin/system", label: "База и копии" },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "Админ / Ментор",
  staff: "Сотрудник",
  student: "Ученик",
  parent: "Родитель / Гость",
};

export function AppHeader() {
  const { user, loading, logout, preview, exitPreview } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isParentGuest = pathname.startsWith("/parent/");
  // разделы SAT (и все страницы сотрудника SAT) — в светлой теме
  const sat = inSatSection(pathname);
  // все рабочие страницы (и результаты теста) — во всю ширину экрана; узкими остаются только вход и страница родителя
  const wide = pathname !== "/" && !isParentGuest;
  setThemeUser(Boolean(user));
  // запоминаем раздел, чтобы общие страницы («Аккаунты», «Команда»…) открывались в нём же
  useEffect(() => rememberSection(pathname), [pathname]);
  useSatTheme(Boolean(user) && (sat || (user?.role === "staff" && pathname.startsWith("/admin"))));
  // кабинет ученика сам скажет, когда выбрал вкладку (SAT или нет)
  useSatThemeReady(!loading && !pathname.startsWith("/dashboard"));

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  const homeHref = user ? homeForRole(user.role) : "/";
  const roleLabel = user
    ? user.role !== "student" && user.staffRoles?.length
      ? user.staffRoles.map((r) => STAFF_ROLE_LABELS[r as StaffRole] ?? r).join(", ")
      : (ROLE_LABELS[user.role] ?? user.role)
    : "";

  const showSwitch = Boolean(user && user.role === "admin" && canOpenGroups(user));

  return (
    <>
    {preview ? (
      <div
        role="status"
        aria-label={preview.kind === "staff" ? "Предпросмотр сотрудника" : "Предпросмотр кабинета ученика"}
        className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2 text-sm print:hidden"
        style={{ background: "#7a2e3b", color: "#fff" }}
      >
        <span>
          {preview.kind === "staff" ? "Сайт глазами сотрудника" : "Предпросмотр кабинета"}: <b className="font-semibold">{preview.name}</b> · только просмотр, изменения не сохраняются
        </span>
        <button
          type="button"
          onClick={() => {
            // полная загрузка: иначе страница ученика успеет увести сотрудника на его главную
            window.location.assign(exitPreview());
          }}
          className="rounded-full px-4 py-1 text-sm font-bold shadow-sm ring-2 ring-white/70 transition hover:scale-[1.03]"
          style={{ background: "#ffffff", color: "#7a2e3b" }}
        >
          Выйти из предпросмотра
        </button>
      </div>
    ) : null}
    <header className="relative z-40 border-b print:hidden border-white/[0.07] bg-[#121b29]/70 text-navy backdrop-blur-md">
      {/* страницы SAT для сотрудников — во всю ширину экрана (широкие таблицы), шапка вместе с ними */}
      <div className={`mx-auto px-4 sm:px-6 ${wide ? "w-full max-w-[1920px] lg:px-10" : `${pathname === "/dashboard" ? "sp-wide-sat " : ""}max-w-6xl`}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 items-center gap-5">
            <Link href={isParentGuest ? "/" : homeHref} className="flex min-w-0 items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-shield.png" alt="" width={34} height={40} className="h-10 w-auto shrink-0" />
              <span className="min-w-0">
                <span className="block whitespace-nowrap text-sm font-medium tracking-[0.12em] sm:text-[15px]">TODAY SCHOLARS</span>
              </span>
            </Link>
            {showSwitch ? <SectionSwitch sat={sat} /> : null}
          </div>

          {isParentGuest ? (
            <p className="shrink-0 text-[11px] text-muted sm:text-xs">Родитель · просмотр</p>
          ) : user ? (
            <div className="flex items-center gap-3">
              <div className="hidden min-w-0 text-right sm:block">
                <p className="text-sm font-medium">{user.name}</p>
                <p className="text-xs text-muted">{roleLabel}</p>
              </div>
              <Button variant="secondary" className="shrink-0" onClick={handleLogout}>
                Выйти
              </Button>
            </div>
          ) : null}
        </div>

        {!isParentGuest && user ? (
          <div className="-mb-px">
            <nav aria-label="Разделы" className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              {user.role === "staff" || (user.role === "admin" && sat) ? (
                <>
                  {/* отчёты об office hours — куратору и руководителю */}
                  {SAT_MAIN.filter((item) => item.href !== "/admin/office-hours" || canRunExtra(user)).map((item) => (
                    <NavLink key={item.href} href={item.href} active={pathname.startsWith(item.href) || (item.href === "/admin/materials" && pathname.startsWith("/admin/sat-homework"))}>
                      {item.label}
                    </NavLink>
                  ))}
                  <NavLink href="/admin/tasks" active={pathname.startsWith("/admin/tasks")}>
                    Задачи
                  </NavLink>
                  {/* куратор и руководитель сами сбрасывают пароли ученикам SAT */}
                  {user.role === "staff" && canManageRoster(user) ? (
                    <NavLink href="/admin/accounts" active={pathname.startsWith("/admin/accounts")}>
                      Входы учеников
                    </NavLink>
                  ) : null}
                </>
              ) : user.role === "admin" ? (
                <>
                  <NavLink href="/admin" active={pathname === "/admin" || pathname.startsWith("/admin/students")}>
                    Ученики
                  </NavLink>
                  <NavLink href="/admin/attendance" active={pathname.startsWith("/admin/attendance")}>
                    Посещаемость
                  </NavLink>
                  {ADMIN_EXTRA_MAIN.map((item) => (
                    <NavLink
                      key={item.href}
                      href={item.href}
                      active={pathname.startsWith(item.href) || (item.href === "/admin/reports" && pathname.startsWith("/admin/summary"))}
                    >
                      {item.label}
                    </NavLink>
                  ))}
                  <NavLink href="/opportunities" active={pathname.startsWith("/opportunities")}>
                    Возможности
                  </NavLink>
                </>
              ) : user.role === "student" ? (
                <>
                  <NavLink href="/dashboard" active={pathname === "/dashboard"}>
                    Кабинет
                  </NavLink>
                  {user.hasSat ? (
                    <NavLink href="/dashboard/materials" active={pathname.startsWith("/dashboard/materials") || pathname.startsWith("/dashboard/homework")}>
                      Материалы
                    </NavLink>
                  ) : null}
                  {user.hasMentoring !== false ? (
                    <>
                      <NavLink href="/opportunities" active={pathname.startsWith("/opportunities")}>
                        Возможности
                      </NavLink>
                    </>
                  ) : null}
                  <NavLink href="/links" active={pathname.startsWith("/links")}>
                    Ссылки
                  </NavLink>
                </>
              ) : null}
              {user.role === "admin" ? <MoreMenu pathname={pathname} user={user} sat={sat} /> : null}
            </nav>
          </div>
        ) : null}
      </div>
    </header>
    </>
  );
}

function NavLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`border-b-2 pb-2.5 pt-1 transition ${
        active
          ? "border-gold text-navy"
          : "border-transparent text-muted hover:text-navy"
      }`}
    >
      {children}
    </Link>
  );
}

function MoreMenu({ pathname, user, sat }: { pathname: string; user: AuthUser; sat: boolean }) {
  const items = ADMIN_MORE.filter((i) => (!i.show || i.show(user)) && !(sat && i.mentoringOnly));
  const active = items.some((i) => pathname.startsWith(i.href));
  const ref = useRef<HTMLDetailsElement>(null);
  // закрывается нажатием в любом другом месте, клавишей Esc и при переходе на другую страницу
  useEffect(() => {
    const close = () => ref.current?.removeAttribute("open");
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    close();
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [pathname]);
  return (
    <details ref={ref} className="group relative">
      <summary
        className={`flex cursor-pointer list-none items-center gap-1 border-b-2 pb-2.5 pt-1 transition [&::-webkit-details-marker]:hidden ${
          active ? "border-gold text-navy" : "border-transparent text-muted hover:text-navy"
        }`}
      >
        Ещё <span aria-hidden className="text-[10px] transition group-open:rotate-180">▼</span>
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-48 rounded-2xl border border-white/10 bg-[#172235] p-1.5 shadow-xl">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")}
            aria-current={pathname.startsWith(item.href) ? "page" : undefined}
            className={`block rounded-xl px-3 py-2 text-sm transition hover:bg-white/5 ${
              pathname.startsWith(item.href) ? "text-gold" : "text-navy"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </details>
  );
}

/** Переключатель «Менторство | SAT» для руководителя: у каждого направления — свои разделы. */
function SectionSwitch({ sat }: { sat: boolean }) {
  return (
    <div role="tablist" aria-label="Направление" className="flex rounded-full border border-white/10 bg-white/[0.03] p-0.5 text-xs">
      {(
        [
          ["/admin", "Менторство", !sat],
          ["/admin/lessons", "SAT", sat],
        ] as const
      ).map(([href, label, on]) => (
        <Link
          key={href}
          href={href}
          role="tab"
          aria-selected={on}
          className={`rounded-full px-3.5 py-1.5 font-semibold tracking-wide transition ${on ? "bg-gold text-gold-ink" : "text-muted hover:text-navy"}`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
