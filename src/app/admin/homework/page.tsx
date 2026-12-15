"use client";

import { RequireAuth } from "@/components/RequireAuth";
import { AdminHomework } from "@/components/homework/AdminHomework";

export default function AdminHomeworkPage() {
  return (
    <RequireAuth role="admin">
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">Домашка</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Задания ученикам</h2>
          <ol className="mt-3 grid max-w-4xl gap-2 text-sm text-muted sm:grid-cols-3">
            <li className="rounded-2xl border border-white/10 px-4 py-3">
              <span className="font-semibold text-gold">1. Вы задаёте.</span> «+ Новое задание» → что сделать, кому (группа или ученики), срок.
            </li>
            <li className="rounded-2xl border border-white/10 px-4 py-3">
              <span className="font-semibold text-gold">2. Ученик сдаёт.</span> У себя в кабинете жмёт «✓ Я сделал(а)», может приложить ответ, ссылку или файл.
            </li>
            <li className="rounded-2xl border border-white/10 px-4 py-3">
              <span className="font-semibold text-gold">3. Вы проверяете на встрече.</span> В журнале встречи ставите ✓ / ½ / ✗ — это идёт в оценку, несделанное переносится.
            </li>
          </ol>
        </div>
        <AdminHomework />
      </div>
    </RequireAuth>
  );
}
