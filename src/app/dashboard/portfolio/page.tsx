"use client";

import { RedirectTo } from "@/components/RedirectTo";
import { RequireAuth } from "@/components/RequireAuth";
import { canOpenMentoring } from "@/lib/staff";
import { blockHref } from "@/lib/student-tabs";

/** Старый адрес: теперь это вкладка кабинета. */
export default function StudentPortfolioPage() {
  return (
    <RequireAuth role="student" allow={canOpenMentoring}>
      <RedirectTo href={`/dashboard${blockHref("sec-activities")}`} />
    </RequireAuth>
  );
}
