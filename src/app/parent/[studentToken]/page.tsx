"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { StudentDashboard } from "@/components/StudentDashboard";
import { useStudents } from "@/context/StudentsContext";
import { Button } from "@/components/ui/Button";
import { logParentVisit } from "@/lib/activity";
import type { StudentProfile } from "@/lib/types";

export default function ParentHubPage({
  params,
}: {
  params: Promise<{ studentToken: string }>;
}) {
  const { studentToken } = use(params);
  const { fetchStudentByToken } = useStudents();
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const next = await fetchStudentByToken(studentToken);
      if (next) logParentVisit(studentToken);
      if (!cancelled) {
        setStudent(next);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [studentToken, fetchStudentByToken]);

  if (loading) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center text-muted">
        Загрузка…
      </div>
    );
  }

  if (!student) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h2 className="text-xl font-semibold text-navy">Ссылка недействительна</h2>
        <p className="mt-2 text-sm text-muted">
          Гостевой токен не найден или был обновлён ментором. Запросите новую
          ссылку у администратора программы.
        </p>
        <Link href="/" className="mt-6 inline-block">
          <Button variant="secondary">На главную</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="sp-rise mx-auto min-w-0 max-w-6xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <p className="text-sm text-muted print:hidden">Страница родителя — только просмотр.</p>
      <StudentDashboard studentId={student.id} accessMode="parent" student={student} parentToken={studentToken} />
    </div>
  );
}
