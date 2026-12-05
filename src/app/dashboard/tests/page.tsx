"use client";

import { RequireAuth } from "@/components/RequireAuth";
import { useSatTheme } from "@/lib/sat-theme";
import { MyTests } from "@/components/tests/MyTests";
import { SatSubPageShell } from "@/components/sat/StudentSatParts";

/** Все тесты ученика на сайте: доступные и пройденные. */
export default function StudentSatTestsPage() {
  useSatTheme(true);
  return (
    <RequireAuth role="student">
      <SatSubPageShell title="Тесты">
        <MyTests />
      </SatSubPageShell>
    </RequireAuth>
  );
}
