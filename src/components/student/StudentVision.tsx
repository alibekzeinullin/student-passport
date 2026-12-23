"use client";

import { useRef, useState } from "react";
import { PdfDownloadButton } from "@/components/PdfDownloadButton";
import { VisionMapView } from "@/components/VisionMapView";
import { useStudents } from "@/context/StudentsContext";
import { createClient } from "@/lib/supabase/client";
import type { AccessMode, StudentProfile } from "@/lib/types";

/** Vision Map во вкладке «Будущее»: ментор правит всё, ученик — только свои цели года, родитель смотрит. */
export function StudentVision({ student, mode, onChange }: { student: StudentProfile; mode: AccessMode; onChange?: (patch: Partial<StudentProfile>) => void }) {
  const { refreshStudents } = useStudents();
  const timer = useRef<number | undefined>(undefined);
  const [draft, setDraft] = useState<StudentProfile | null>(null);
  const [error, setError] = useState("");

  const saveGoals = (patch: Partial<StudentProfile>) => {
    const vm = patch.visionMap;
    if (!vm) return;
    setDraft({ ...(draft ?? student), visionMap: vm });
    // Сохраняем через полсекунды после последней правки
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void createClient()
        .rpc("update_my_vision_goals", { p_academic: vm.futureAcademicGoals, p_other: vm.futureOtherGoals })
        .then(({ error: err }) => {
          setError(err ? "Не удалось сохранить цели. Проверьте интернет и попробуйте ещё раз." : "");
          if (err) console.error(err);
          else void refreshStudents();
        });
    }, 500);
  };

  return (
    <section id="sec-vision" className="scroll-mt-20 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-navy">Vision Map — цели на год</h3>
          {mode === "student" ? (
            <p className="mt-0.5 text-sm text-muted">Карту составляет ментор. Свои цели года (Future Review внизу) вы вписываете и отмечаете сами.</p>
          ) : null}
        </div>
        {mode !== "student" ? <PdfDownloadButton student={student} reportType="vision" /> : null}
      </div>
      {error ? <p className="text-sm text-burgundy">{error}</p> : null}
      <VisionMapView
        student={mode === "student" ? (draft ?? student) : student}
        editable={mode === "admin"}
        goalsEditable={mode === "student"}
        onChange={mode === "admin" ? onChange : mode === "student" ? saveGoals : undefined}
      />
    </section>
  );
}
