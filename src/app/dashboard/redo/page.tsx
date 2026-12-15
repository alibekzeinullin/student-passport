"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { loadResults, studentPractices, type ResultsData } from "@/lib/results";
import { useLive } from "@/lib/live";
import { Redo } from "@/components/sat/Redo";

/** Все темы практисов ученика — от самой слабой (с главной сюда ведёт «Все темы →»). */
export default function StudentRedoPage() {
  useSatTheme(true);
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [results, setResults] = useState<ResultsData | null>(null);
  const [rev, setRev] = useState(0);
  useLive(["practices", "practice_results"], () => setRev((r) => r + 1));

  useEffect(() => {
    let cancelled = false;
    void loadResults()
      .catch(() => null)
      .then((r) => {
        if (!cancelled) setResults(r);
      });
    return () => {
      cancelled = true;
    };
  }, [rev]);

  const practices = useMemo(
    () => (results && studentId ? studentPractices(studentId, results) : []),
    [results, studentId],
  );

  return (
    <RequireAuth role="student">
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <Link href="/dashboard" className="text-sm text-muted hover:text-navy">
          ← В кабинет
        </Link>
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy">Что перерешать</h2>
        </div>
        {results ? (
          <Redo practices={practices} results={results} />
        ) : (
          <p className="text-sm text-muted">Загрузка…</p>
        )}
      </div>
    </RequireAuth>
  );
}
