"use client";

import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { createClient } from "@/lib/supabase/client";
import { isHead } from "@/lib/staff";

/** «Посмотреть как ученик» — открывает кабинет ученика в предпросмотре (только чтение) */
export function PreviewButton({ studentId, name = "", className = "" }: { studentId: string; name?: string; className?: string }) {
  const { enterPreview, realUser } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // предпросмотр — только для руководителя
  if (!realUser || realUser.role === "student" || !isHead(realUser)) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        let shown = name;
        if (!shown) {
          const { data } = await createClient().from("students").select("first_name, last_name").eq("id", studentId).maybeSingle();
          const s = data as { first_name: string; last_name: string } | null;
          shown = s ? `${s.last_name} ${s.first_name}`.trim() : "Ученик";
        }
        enterPreview({ kind: "student", studentId, name: shown, back: pathname });
        router.push("/dashboard");
      }}
      className={`inline-flex items-center gap-1.5 rounded-full border border-gold/50 px-3 py-1 text-xs font-semibold text-gold hover:bg-gold/10 ${className}`}
    >
      <span aria-hidden="true">👁</span> Посмотреть как ученик
    </button>
  );
}

/** «Посмотреть как сотрудник» — руководитель видит сайт глазами учителя или куратора (только чтение) */
export function StaffPreviewButton({ userId, name }: { userId: string; name: string }) {
  const { enterPreview, realUser } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  if (!realUser || !isHead(realUser) || userId === realUser.id) return null;
  return (
    <button
      type="button"
      onClick={() => {
        enterPreview({ kind: "staff", studentId: "", userId, name, back: pathname });
        router.push("/admin");
      }}
      className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-gold/50 px-2.5 py-0.5 text-xs font-semibold text-gold hover:bg-gold/10"
      aria-label={`Посмотреть как сотрудник: ${name}`}
    >
      <span aria-hidden="true">👁</span> Посмотреть как сотрудник
    </button>
  );
}
