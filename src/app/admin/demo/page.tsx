"use client";

import { useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { PreviewButton } from "@/components/PreviewButton";
import { Button } from "@/components/ui/Button";
import { useStudents } from "@/context/StudentsContext";
import { clearCache } from "@/lib/cache";
import { createClient } from "@/lib/supabase/client";

/** Пробный ученик для консультаций: открыть глазами родителя, ученика или ментора и вернуть исходные данные. */
export default function DemoPage() {
  const { demoStudent, loading, refreshStudents } = useStudents();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const reset = async () => {
    if (demoStudent && !window.confirm("Вернуть пробному ученику исходные данные?\n\nВсё, что вы у него поменяли, пропадёт. Даты встреч и дедлайнов станут свежими.")) return;
    setBusy(true);
    setMsg(null);
    const { error } = await createClient().rpc("reset_demo_student");
    if (error) {
      console.error(error);
      setMsg({ ok: false, text: "Не получилось. Попробуйте ещё раз." });
    } else {
      clearCache();
      await refreshStudents();
      setMsg({ ok: true, text: "Готово: данные исходные, даты свежие." });
    }
    setBusy(false);
  };

  const name = demoStudent ? `${demoStudent.lastName} ${demoStudent.firstName}`.trim() : "";
  return (
    <RequireAuth role="admin">
      <div className="sp-rise mx-auto w-full min-w-0 max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">Для консультаций</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Пример для родителей</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Вымышленный ученик, на котором удобно показать программу. В реестре, посещаемости, группах, домашке и отчётах его нет.
          </p>
        </div>

        {msg ? (
          <p role="status" className={`rounded-2xl border px-4 py-2.5 text-sm ${msg.ok ? "border-gold/30 bg-gold/10 text-navy" : "border-burgundy/30 bg-burgundy/10 text-burgundy"}`}>
            {msg.text}
          </p>
        ) : null}

        {demoStudent ? (
          <>
            <section aria-label="Пробный ученик" className="sp-glass space-y-5 rounded-3xl border px-6 py-6">
              <div>
                <h3 className="text-2xl font-light text-navy">{name}</h3>
                <p className="mt-0.5 text-sm text-muted">{[demoStudent.className && `${demoStudent.className} класс`, demoStudent.school].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={`/parent/${demoStudent.parentAccessToken}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center rounded-full bg-gold px-6 text-sm font-semibold text-gold-ink transition hover:brightness-110"
                >
                  Показать родителям
                </a>
                <Link href={`/admin/students/${demoStudent.id}`} className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-5 text-sm text-navy transition hover:border-gold/60">
                  Карточка ментора
                </Link>
                <PreviewButton studentId={demoStudent.id} name={name} />
              </div>
              <p className="text-sm text-muted">«Показать родителям» открывает страницу родителя в новой вкладке, только просмотр.</p>
            </section>
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" disabled={busy} onClick={() => void reset()} className="min-h-11 rounded-full border border-white/15 px-5 text-sm text-navy transition hover:border-gold/60 disabled:opacity-50">
                {busy ? "Обновляю…" : "Обновить даты и вернуть исходные данные"}
              </button>
              <p className="text-sm text-muted">Нажимайте, если даты устарели или вы что-то поменяли во время показа.</p>
            </div>
          </>
        ) : loading ? (
          <p className="text-muted">Загрузка…</p>
        ) : (
          <Button type="button" disabled={busy} onClick={() => void reset()}>
            {busy ? "Создаю…" : "Создать пробного ученика"}
          </Button>
        )}
      </div>
    </RequireAuth>
  );
}
