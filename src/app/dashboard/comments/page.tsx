"use client";

import { useEffect, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { loadComments, type CommentRow } from "@/lib/results";
import { useLive } from "@/lib/live";
import { CommentsList, SatSubPageShell } from "@/components/sat/StudentSatParts";

/** Все комментарии учителей SAT для ученика и семьи. */
export default function StudentSatCommentsPage() {
  useSatTheme(true);
  const { user } = useAuth();
  const studentId = user?.studentId;
  const [comments, setComments] = useState<CommentRow[] | null>(null);
  const [rev, setRev] = useState(0);
  useLive(["sat_comments"], () => setRev((r) => r + 1));

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    void loadComments(studentId)
      .catch(() => [] as CommentRow[])
      .then((c) => {
        if (!cancelled) setComments(c.filter((x) => x.visibility === "family"));
      });
    return () => {
      cancelled = true;
    };
  }, [studentId, rev]);

  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Комментарии учителей">
        <section className="sp-glass rounded-3xl border px-5 py-4">
          {comments ? <CommentsList comments={comments} /> : <p className="text-sm text-muted">Загрузка…</p>}
        </section>
      </SatSubPageShell>
    </RequireAuth>
  );
}
