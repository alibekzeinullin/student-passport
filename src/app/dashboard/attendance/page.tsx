"use client";

import { useEffect, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { fmtDay, hhmm, lessonSubject } from "@/lib/lessons";
import { loadMyAttendance, type MyAttendance } from "@/lib/sat-student";
import { useLive } from "@/lib/live";
import { SAT_COLORS } from "@/lib/sat-colors";
import { SatSubPageShell } from "@/components/sat/StudentSatParts";

const STATUS = {
  present: { label: "были", bg: "#e3f3e8", fg: "#1f6b3a" },
  late: { label: "опоздали", bg: "#fbf0d9", fg: "#8a5a0b" },
  absent: { label: "не были", bg: "#fbe6e4", fg: "#9b2c22" },
} as const;
type Filter = "all" | "late" | "absent";

/** Посещаемость SAT ученика: каждое занятие, опоздания с минутами, пропуски. */
export default function StudentAttendancePage() {
  useSatTheme(true);
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [rows, setRows] = useState<MyAttendance[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [rev, setRev] = useState(0);
  useLive(["lesson_marks"], () => setRev((r) => r + 1));

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    loadMyAttendance(studentId)
      .then((r) => {
        if (!cancelled) setRows(r);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [studentId, rev]);

  const n = (a: MyAttendance["attendance"]) => (rows ?? []).filter((r) => r.attendance === a).length;
  const shown = (rows ?? []).filter((r) => filter === "all" || r.attendance === filter);

  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Посещаемость">
        {error ? <p className="text-sm text-burgundy">{error}</p> : null}
        {!rows ? (
          !error ? <p className="text-sm text-muted">Загрузка…</p> : null
        ) : !rows.length ? (
          <p className="text-sm text-muted">Отметок пока нет — они появятся после первого занятия.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Фильтр">
              {(
                [
                  ["all", "Все занятия", rows.length],
                  ["absent", "Пропуски", n("absent")],
                  ["late", "Опоздания", n("late")],
                ] as const
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={`rounded-full border px-4 py-2 text-sm ${filter === id ? "border-gold bg-gold font-semibold text-gold-ink" : "border-navy/15 text-navy hover:border-gold"}`}
                >
                  {label} {count}
                </button>
              ))}
            </div>
            <ul className="sp-glass divide-y divide-navy/10 rounded-3xl border px-4 sm:px-5">
              {shown.map((r) => {
                const s = STATUS[r.attendance];
                const sub = lessonSubject(r.title);
                return (
                  <li key={r.lesson_id} className="flex items-center gap-3 py-3">
                    <span className="w-24 shrink-0 text-xs text-muted">
                      <span className="block text-sm text-navy">{fmtDay(r.lesson_date)}</span>
                      {hhmm(r.starts_at)}
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-semibold" style={{ color: sub ? SAT_COLORS[sub] : undefined }}>
                        {r.title || "Занятие"}
                      </span>
                      {r.topic ? <span className="block break-words text-xs text-muted">{r.topic}</span> : null}
                    </span>
                    <span className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold" style={{ background: s.bg, color: s.fg }}>
                      {s.label}
                      {r.attendance === "late" && r.late_min ? ` на ${r.late_min} мин` : ""}
                    </span>
                  </li>
                );
              })}
              {!shown.length ? <li className="py-4 text-sm text-muted">{filter === "absent" ? "Пропусков нет." : "Опозданий нет."}</li> : null}
            </ul>
          </>
        )}
      </SatSubPageShell>
    </RequireAuth>
  );
}
