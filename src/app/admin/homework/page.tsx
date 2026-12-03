"use client";

import { RequireAuth } from "@/components/RequireAuth";
import { AdminHomework } from "@/components/homework/AdminHomework";

export default function AdminHomeworkPage() {
  return (
    <RequireAuth role="admin">
      <div className="sp-rise mx-auto min-w-0 max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">Домашка</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Задания ученикам</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Назначайте задание группам и отдельным ученикам. Ученик отмечает, что сделал, и прикладывает ссылку, файл или ответ.
            На встрече в журнале вы ставите ✓ / ½ / ✗ — из этого считается оценка «выполнение», а несделанное переносится.
          </p>
        </div>
        <AdminHomework />
      </div>
    </RequireAuth>
  );
}
