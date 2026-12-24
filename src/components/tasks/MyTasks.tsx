"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLive } from "@/lib/live";
import { loadMyOpenTasks, PRIORITY, updateTask, type StaffTask, type TaskStatus } from "@/lib/tasks";

const SHOW = 5;

/** «Мои задачи» на первой странице раздела SAT: что сделать, с канбана. Нет задач — блока нет. */
export function MyTasks({ userId, today }: { userId: string; today: string }) {
  const [tasks, setTasks] = useState<StaffTask[]>([]);
  const [all, setAll] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setTasks(await loadMyOpenTasks(userId, "sat"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [userId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useLive(["staff_tasks"], () => void load());

  const move = async (t: StaffTask, status: TaskStatus) => {
    setError("");
    try {
      await updateTask(t.id, { status });
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  };

  if (!tasks.length && !error) return null;
  const shown = all ? tasks : tasks.slice(0, SHOW);
  return (
    <section aria-label="Мои задачи" className="rounded-3xl border border-gold/40 bg-[var(--card)] px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-navy">
          Мои задачи <span className="ml-1 text-sm font-normal text-muted">{tasks.length}</span>
        </h3>
        <Link href="/admin/tasks" className="text-sm text-gold hover:underline">
          Открыть доску →
        </Link>
      </div>
      {error ? <p className="mt-2 text-sm text-burgundy">{error}</p> : null}
      <ul className="mt-2 divide-y divide-navy/[0.07]">
        {shown.map((t) => {
          const overdue = !!t.due_on && t.due_on < today;
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-sm">
              <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PRIORITY[t.priority].color }} title={PRIORITY[t.priority].label} />
              <span className="line-clamp-2 min-w-0 flex-1 basis-64 text-navy" title={t.title}>
                {t.title}
              </span>
              {t.due_on ? (
                <span className={`whitespace-nowrap text-xs ${overdue ? "font-semibold text-burgundy" : "text-muted"}`}>
                  {overdue ? "просрочено · " : "до "}
                  {new Date(`${t.due_on}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
                </span>
              ) : null}
              <span className="flex gap-2">
                {t.status === "todo" ? (
                  <button type="button" onClick={() => void move(t, "doing")} className="rounded-full border border-navy/15 px-3 py-1 text-xs text-navy hover:border-gold">
                    Взять в работу
                  </button>
                ) : (
                  <span className="self-center text-xs text-muted">в работе</span>
                )}
                <button type="button" onClick={() => void move(t, "done")} className="rounded-full bg-gold px-3 py-1 text-xs font-semibold text-gold-ink">
                  Готово
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {tasks.length > SHOW ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-xs text-muted hover:text-navy hover:underline">
          {all ? "Свернуть" : `Показать ещё ${tasks.length - SHOW}`}
        </button>
      ) : null}
    </section>
  );
}
