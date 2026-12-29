"use client";

import { useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { loadStudentCourses } from "@/lib/courses";
import { loadResults, studentMocks, type ResultsData } from "@/lib/results";
import { computeAchievements, loadMyMarks, loadOfficial, type MyMark, type OfficialResult } from "@/lib/sat-student";
import { AchievementsGrid, SatSubPageShell } from "@/components/sat/StudentSatParts";

/** Все награды SAT ученика по группам. */
export default function StudentSatAchievementsPage() {
  useSatTheme(true);
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [data, setData] = useState<{ results: ResultsData | null; marks: MyMark[]; official: OfficialResult[]; target: number | null } | null>(null);

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    void Promise.all([
      loadResults().catch(() => null),
      loadMyMarks(studentId),
      loadOfficial(studentId).catch(() => [] as OfficialResult[]),
      loadStudentCourses(studentId),
    ]).then(([results, marks, official, courses]) => {
      if (cancelled) return;
      setData({ results, marks, official, target: courses.find((c) => c.course_id === "sat")?.target_score ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const list = useMemo(() => {
    if (!data?.results || !studentId) return [];
    return computeAchievements({
      marks: data.marks,
      mocks: studentMocks(studentId, data.results),
      official: data.official,
      practiceResults: data.results.practiceResults,
      practices: [...data.results.practices, ...data.results.hiddenPractices],
      studentId,
      target: data.target,
    });
  }, [data, studentId]);
  const earned = list.filter((a) => a.earned).length;

  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Achievements" wide>
        <p className="text-sm text-muted">
          Получено <span className="font-semibold text-gold">{earned}</span> из {list.length}.<span className="hidden sm:inline"> Наведите на награду, чтобы увидеть, за что она.</span>
        </p>
        <section className="sp-glass rounded-3xl border px-5 py-5">
          {data ? <AchievementsGrid list={list} /> : <p className="text-sm text-muted">Загрузка…</p>}
        </section>
      </SatSubPageShell>
    </RequireAuth>
  );
}
