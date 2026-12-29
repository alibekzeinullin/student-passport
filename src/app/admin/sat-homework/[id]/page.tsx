"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RequireAuth } from "@/components/RequireAuth";
import { canOpenGroups } from "@/lib/staff";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { MathText } from "@/components/tests/MathText";
import { createClient } from "@/lib/supabase/client";
import {
  deleteHomework,
  fmtDeadline,
  fmtDuration,
  HW_STATUS_LABEL,
  loadHwQuestionStats,
  loadHwResults,
  updateHomeworkAssignment,
  type HwQuestionStat,
  type HwResultRow,
} from "@/lib/hw-site";

const STATUS_TONE: Record<HwResultRow["status"], string> = {
  done: "bg-emerald-500/15 text-emerald-300",
  partial: "bg-gold/15 text-gold",
  none: "bg-burgundy/15 text-burgundy",
  waiting: "border border-white/15 text-muted",
};

export default function HomeworkDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<HwResultRow[] | null>(null);
  const [stats, setStats] = useState<HwQuestionStat[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [t, r, s] = await Promise.all([
        createClient().from("online_tests").select("title").eq("id", id).maybeSingle(),
        loadHwResults(id),
        loadHwQuestionStats(id),
      ]);
      setTitle((t.data as { title?: string } | null)?.title ?? "Домашка");
      setRows(r);
      setStats(s);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const run = async (fn: () => Promise<void>, done: string) => {
    try {
      await fn();
      setNotice(done);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // по группам
  const byGroup = new Map<string, HwResultRow[]>();
  for (const r of rows ?? []) byGroup.set(r.assignment_id, [...(byGroup.get(r.assignment_id) ?? []), r]);

  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <Link href="/admin/sat-homework" className="text-sm text-muted hover:text-navy">
          ← Все домашки
        </Link>
        {error ? <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</p> : null}
        {notice ? <p className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold">{notice}</p> : null}

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">Домашка</p>
            <h2 className="mt-1 text-3xl font-light tracking-tight text-navy">{title}</h2>
            <p className="mt-1 text-sm text-muted">Заданий: {stats.length}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={`/admin/tests/${id}`} className="rounded-full border border-white/15 px-4 py-2 text-sm text-navy hover:border-gold/60">
              Изменить задания и ответы
            </Link>
            <button
              type="button"
              className="text-xs text-burgundy hover:underline"
              onClick={() => {
                if (window.confirm(`Удалить домашку «${title}» вместе с ответами учеников?`)) void run(() => deleteHomework(id), "Домашка удалена").then(() => router.push("/admin/sat-homework"));
              }}
            >
              удалить домашку
            </button>
          </div>
        </div>

        {rows === null ? (
          !error ? <p className="text-muted">Загрузка…</p> : null
        ) : (
          Array.from(byGroup.values()).map((list) => {
            const a = list[0];
            const done = list.filter((r) => r.status === "done").length;
            const times = list.map((r) => r.active_sec).filter((x): x is number => x != null && x > 0).sort((x, y) => x - y);
            const median = times.length ? times[Math.floor((times.length - 1) / 2)] : null;
            return (
              <section key={a.assignment_id} className="sp-glass rounded-3xl border px-5 py-5 sm:px-6" aria-label={`Группа ${a.group_name}`}>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h3 className="text-lg text-navy">{a.group_name}</h3>
                    <p className="text-sm text-muted">
                      Сдали: <span className="font-semibold text-navy">{done}</span> из {list.length} · срок {fmtDeadline(a.closes_at)} · «сдал» от {a.pass_pct ?? 0}%
                      {median != null ? ` · обычно решают за ${fmtDuration(median)}` : ""}
                    </p>
                  </div>
                  <DeadlineEdit
                    closesAt={a.closes_at}
                    pass={a.pass_pct ?? 0}
                    onSave={(closes, pass) => run(() => updateHomeworkAssignment(a.assignment_id, { closes_at: closes, pass_pct: pass }), `Сохранено: ${a.group_name}`)}
                  />
                </div>
                <div className="mt-3 overflow-x-auto rounded-2xl border border-white/10">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="border-b border-white/[0.07] text-left text-xs uppercase tracking-[0.12em] text-muted">
                        <th className="px-4 py-2.5 font-normal">Ученик</th>
                        <th className="px-4 py-2.5 font-normal">Результат</th>
                        <th className="px-4 py-2.5 font-normal">Время</th>
                        <th className="px-4 py-2.5 font-normal">Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => {
                        const pct = r.best_score != null && r.max_score ? Math.round((100 * Number(r.best_score)) / Number(r.max_score)) : null;
                        return (
                          <tr key={r.student_id} className="border-b border-white/[0.04]">
                            <td className="px-4 py-2.5 text-navy">{r.full_name}</td>
                            <td className="px-4 py-2.5 text-navy">
                              {pct != null ? `${Number(r.best_score)}/${Number(r.max_score)} · ${pct}%` : "—"}
                              {r.in_progress ? <span className="ml-2 text-xs text-muted">решает сейчас</span> : null}
                              {r.late ? <span className="ml-2 rounded-full bg-burgundy/10 px-2 py-0.5 text-xs text-burgundy">поздно</span> : null}
                            </td>
                            <td className="px-4 py-2.5 text-navy" title={r.wall_sec != null ? `С «Начать» до «Сдать»: ${fmtDuration(r.wall_sec)}` : undefined}>
                              {r.active_sec != null ? fmtDuration(r.active_sec) : "—"}
                              {r.wall_sec != null && r.active_sec != null && r.wall_sec - r.active_sec > 600 ? (
                                <span className="block text-xs text-muted">с перерывами: {fmtDuration(r.wall_sec)}</span>
                              ) : null}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[r.status]}`}>{HW_STATUS_LABEL[r.status]}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })
        )}

        {stats.some((s) => s.answered) ? (
          <section className="sp-glass rounded-3xl border px-5 py-5 sm:px-6" aria-label="Где ошибаются">
            <h3 className="text-lg text-navy">Где ошибаются</h3>
            <p className="text-sm text-muted">По ответам учеников, сначала самые трудные задания.</p>
            <ul className="mt-3 space-y-2">
              {[...stats]
                .filter((s) => s.answered)
                .sort((a, b) => a.correct / a.answered - b.correct / b.answered)
                .slice(0, 10)
                .map((s) => {
                  const pct = Math.round((100 * s.correct) / s.answered);
                  return (
                    <li key={s.question_id} className="flex items-start gap-3 rounded-xl border border-white/10 px-3 py-2 text-sm">
                      <span className={`w-14 shrink-0 font-semibold ${pct < 50 ? "text-burgundy" : pct < 80 ? "text-gold" : "text-emerald-300"}`}>{pct}%</span>
                      <span className="min-w-0">
                        <span className="text-xs text-muted">
                          Задание {s.n}
                          {s.topic ? ` · ${s.topic}` : ""} · верно {s.correct} из {s.answered}
                        </span>
                        <MathText text={s.stem} className="block text-navy" />
                      </span>
                    </li>
                  );
                })}
            </ul>
          </section>
        ) : null}
      </div>
    </RequireAuth>
  );
}

function DeadlineEdit({ closesAt, pass, onSave }: { closesAt: string | null; pass: number; onSave: (closes: string, pass: number) => Promise<void> }) {
  const d = closesAt ? new Date(closesAt) : new Date();
  const [date, setDate] = useState(d.toLocaleDateString("sv-SE", { timeZone: "Asia/Almaty" }));
  const [time, setTime] = useState(d.toLocaleTimeString("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit" }));
  const [p, setP] = useState(pass);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-navy hover:border-gold/60">
        Изменить срок или порог
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Input aria-label="Дата срока" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="!w-40" />
      <Input aria-label="Время срока" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="!w-28" />
      <Input aria-label="Порог, %" type="number" min={0} max={100} value={p} onChange={(e) => setP(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} className="!w-20" />
      <Button
        type="button"
        onClick={async () => {
          await onSave(`${date}T${time}:00+05:00`, p);
          setOpen(false);
        }}
      >
        Сохранить
      </Button>
    </div>
  );
}
