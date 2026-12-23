"use client";

import { use } from "react";
import { RedirectTo } from "@/components/RedirectTo";
import { RequireAuth } from "@/components/RequireAuth";
import { blockHref } from "@/lib/student-tabs";

/** Старый адрес: теперь это вкладка карточки ученика. */
export default function AdminStudentPortfolioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <RequireAuth role="admin">
      <RedirectTo href={`/admin/students/${id}${blockHref("sec-activities")}`} />
    </RequireAuth>
  );
}
