"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RequireAuth } from "@/components/RequireAuth";
import { StudentDashboard } from "@/components/StudentDashboard";
import { SatCourseTab } from "@/components/courses/SatCourseTab";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme, useSatThemeReady } from "@/lib/sat-theme";
import { hasMentoring, loadStudentCourses, type StudentCourse } from "@/lib/courses";

const MENTORING = "mentoring";
const TAB_KEY = "sp-dashboard-tab";

function storedTab(): string | null {
  try {
    return localStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

export default function DashboardPage() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}

function Dashboard() {
  const router = useRouter();
  // ссылка на вкладку менторства (?tab=essays) важнее, чем последний открытый курс
  const deepLink = useSearchParams().get("tab") !== null;
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [courses, setCourses] = useState<StudentCourse[] | null>(null);
  const [tab, setTab] = useState<string | null>(null);

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    void loadStudentCourses(studentId).then((list) => {
      if (cancelled) return;
      // открываем ту вкладку, на которой ученик был в прошлый раз
      setTab((t) => t ?? storedTab());
      setCourses(list);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const extra = (courses ?? []).filter((c) => c.course_id !== MENTORING);
  const tabs = [
    ...(courses && hasMentoring(courses) ? [{ id: MENTORING, label: "Менторство" }] : []),
    ...extra.map((c) => ({ id: c.course_id, label: c.course_name })),
  ];
  // Пока курсы грузятся — показываем менторство, как раньше
  const wanted = deepLink ? MENTORING : tab;
  const current = wanted && tabs.some((t) => t.id === wanted) ? wanted : (tabs[0]?.id ?? MENTORING);
  const course = extra.find((c) => c.course_id === current);
  useSatThemeReady(courses !== null);
  // пока курсы грузятся, а в прошлый раз была вкладка SAT — держим светлую тему, чтобы не мигало синим
  useSatTheme(courses === null && !deepLink && storedTab() === "sat");

  // запоминаем открытую вкладку и тогда, когда она одна (ученик только SAT) — по ней другие страницы
  // («Ссылки», возврат в кабинет) сразу берут светлую тему SAT, не дожидаясь загрузки курсов
  useEffect(() => {
    if (courses === null) return;
    try {
      localStorage.setItem(TAB_KEY, current);
    } catch {
      /* без запоминания */
    }
  }, [courses, current]);

  const choose = (id: string) => {
    setTab(id);
    if (deepLink) router.replace("/dashboard", { scroll: false });
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      /* без запоминания */
    }
  };

  return (
    <RequireAuth role="student">
      <div
        className={`mx-auto min-w-0 px-4 py-6 sm:px-6 sm:py-8 w-full max-w-[1920px] lg:px-10`}
      >
        {tabs.length > 1 ? (
          <div role="tablist" aria-label="Курсы" className="mb-6 flex gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1 sm:w-fit">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={current === t.id}
                onClick={() => choose(t.id)}
                className={`flex-1 rounded-full px-5 py-2 text-sm transition sm:flex-none ${
                  current === t.id ? "bg-gold font-semibold text-gold-ink" : "text-muted hover:text-navy"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        ) : null}
        {studentId && courses && current === MENTORING ? <StudentDashboard studentId={studentId} accessMode="student" /> : null}
        {course?.course_id === "sat" && studentId ? <SatCourseTab course={course} studentId={studentId} /> : null}
      </div>
    </RequireAuth>
  );
}
