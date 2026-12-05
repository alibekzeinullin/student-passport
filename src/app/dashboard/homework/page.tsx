"use client";

import { useEffect, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { isoDate, type LessonRow } from "@/lib/lessons";
import { loadHomeworkLessons, loadMyMarks, type MyMark } from "@/lib/sat-student";
import { useLive } from "@/lib/live";
import { HomeworkList, SatSubPageShell } from "@/components/sat/StudentSatParts";

/** Все домашние задания SAT ученика (с главной — «Все →»). */
export default function StudentSatHomeworkPage() {
  useSatTheme(true);
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [lessons, setLessons] = useState<LessonRow[] | null>(null);
  const [marks, setMarks] = useState<MyMark[]>([]);
  const [rev, setRev] = useState(0);
  useLive(["lessons", "lesson_marks"], () => setRev((r) => r + 1));

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    void Promise.all([loadHomeworkLessons(isoDate(new Date()), 200), loadMyMarks(studentId)]).then(([l, m]) => {
      if (cancelled) return;
      setLessons(l);
      setMarks(m);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId, rev]);

  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Домашние задания">
        <section className="sp-glass rounded-3xl border px-5 py-4">
          {lessons ? <HomeworkList lessons={lessons} marks={marks} /> : <p className="text-sm text-muted">Загрузка…</p>}
        </section>
      </SatSubPageShell>
    </RequireAuth>
  );
}
