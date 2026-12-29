"use client";

import { useEffect, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { isoDate, type LessonRow } from "@/lib/lessons";
import { loadHomeworkLessons, loadMyMarks, type MyMark } from "@/lib/sat-student";
import { useLive } from "@/lib/live";
import { HomeworkList, SatSubPageShell } from "@/components/sat/StudentSatParts";
import { SiteHomeworkRows } from "@/components/sat/SiteHomework";
import { StudentMaterialTabs } from "@/components/materials/StudentMaterialTabs";
import { loadMyHomework, type MyHomework } from "@/lib/hw-site";

/** Все домашние задания SAT ученика (с главной — «Все →»). */
export default function StudentSatHomeworkPage() {
  useSatTheme(true);
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [lessons, setLessons] = useState<LessonRow[] | null>(null);
  const [marks, setMarks] = useState<MyMark[]>([]);
  const [site, setSite] = useState<MyHomework[]>([]);
  const [rev, setRev] = useState(0);
  useLive(["lessons", "lesson_marks", "test_assignments"], () => setRev((r) => r + 1));

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    void Promise.all([loadHomeworkLessons(isoDate(new Date()), 200), loadMyMarks(studentId), loadMyHomework()]).then(([l, m, h]) => {
      if (cancelled) return;
      setLessons(l);
      setMarks(m);
      setSite(h);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId, rev]);

  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Материалы">
        <StudentMaterialTabs active="homework" />
        {site.length ? (
          <section className="sp-glass rounded-3xl border px-5 py-4" aria-label="Домашки на сайте">
            <h3 className="mb-3 text-lg text-navy">Решить на сайте</h3>
            <SiteHomeworkRows items={site} />
          </section>
        ) : null}
        <section className="sp-glass rounded-3xl border px-5 py-4">
          {lessons ? <HomeworkList lessons={lessons} marks={marks} /> : <p className="text-sm text-muted">Загрузка…</p>}
        </section>
      </SatSubPageShell>
    </RequireAuth>
  );
}
