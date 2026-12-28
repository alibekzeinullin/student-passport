"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Label, Select } from "@/components/ui/Field";
import { SessionReportForm } from "@/components/sat/SessionReportForm";
import { useAuth } from "@/context/AuthContext";
import { useDraft } from "@/lib/draft";
import { astanaParts, loadExtraRequests, type ExtraRequest } from "@/lib/extra";
import { friendly, loadGroupsData, type GroupsData } from "@/lib/groups";
import { addDays, fmtDay, isoDate } from "@/lib/lessons";
import { useLive } from "@/lib/live";
import { SAT_COLORS } from "@/lib/sat-colors";
import {
  deleteSessionReport,
  fmtDuration,
  loadPastOfficeHours,
  loadSessionReports,
  saveSessionReport,
  SESSION_LABELS,
  type OhLesson,
  type SessionKind,
  type SessionReport,
} from "@/lib/session-reports";
import { canRunExtra, isHead } from "@/lib/staff";
import { loadTeam } from "@/lib/tasks";

const COLOR: Record<SessionKind, string> = { office_hours: SAT_COLORS.office_hours, extra: SAT_COLORS.extra };
/** о занятиях старше этого не напоминаем */
const REMIND_DAYS = 30;

/** Занятие, по которому пишут отчёт: новое, из расписания, из заявки или правка готового. */
interface Target {
  key: string;
  report?: SessionReport;
  kind: SessionKind;
  held_on: string;
  topic: string;
  duration: string;
  group_id: string;
  student_ids: string[];
  extra_id: string | null;
  lesson_id: string | null;
}

interface PageData {
  reports: SessionReport[];
  lessons: OhLesson[];
  extras: ExtraRequest[];
  groups: GroupsData;
  names: Map<string, string>;
}

function monthLabel(ym: string): string {
  const s = new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
  return s[0].toUpperCase() + s.slice(1);
}

/** Office hours куратора: отчёт о каждом проведённом занятии — дата, тема, длительность, общая обратная связь. */
export default function OfficeHoursPage() {
  const { user } = useAuth();
  const today = isoDate(new Date());
  const [data, setData] = useState<PageData | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [target, setTarget, forgetTarget] = useDraft<Target | null>("oh:target", null);
  const [month, setMonth] = useState("");

  const load = useCallback(async () => {
    try {
      const day = isoDate(new Date());
      const [reports, lessons, extras, groups, team] = await Promise.all([
        loadSessionReports(),
        loadPastOfficeHours(addDays(day, -REMIND_DAYS), day),
        loadExtraRequests(),
        loadGroupsData(),
        loadTeam(),
      ]);
      setData({ reports, lessons, extras, groups, names: new Map(team.map((m) => [m.user_id, m.full_name])) });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useLive(["sat_session_reports", "sat_extra_requests", "lessons"], () => void load());

  const run = async (fn: () => Promise<void>, ok: string): Promise<boolean> => {
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      await load();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: friendly((e as Error).message) });
      return false;
    }
  };

  const groups = useMemo(() => (data?.groups.groups ?? []).filter((g) => !g.archived), [data]);
  const groupName = (id: string | null) => data?.groups.groups.find((g) => g.id === id)?.name ?? "";
  const studentName = (id: string) => data?.groups.roster.find((r) => r.student_id === id)?.full_name ?? "ученик";

  const open = (t: Target) => {
    setMsg(null);
    setTarget(t);
    window.setTimeout(() => document.getElementById("oh-form")?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  };
  const blank = (): Target => ({ key: "new", kind: "office_hours", held_on: today, topic: "", duration: "60", group_id: "", student_ids: [], extra_id: null, lesson_id: null });

  // проведено (или время прошло), а отчёта ещё нет
  const waiting: { t: Target; title: string; hint: string }[] = [];
  if (data) {
    const lessonsDone = new Set(data.reports.map((r) => r.lesson_id));
    const extrasDone = new Set(data.reports.map((r) => r.extra_id));
    const now = new Date().toISOString();
    data.extras
      .filter((x) => !extrasDone.has(x.id) && (x.status === "done" || (x.scheduled_at && new Date(x.scheduled_at).toISOString() < now)))
      .forEach((x) => {
        const at = x.scheduled_at ?? x.done_at ?? now;
        waiting.push({
          t: { key: `x-${x.id}`, kind: "extra", held_on: astanaParts(at).date, topic: "", duration: "60", group_id: x.group_id, student_ids: x.student_ids, extra_id: x.id, lesson_id: null },
          title: `${astanaParts(at).label} · ${x.group_name}`,
          hint: `${x.student_names.join(", ")} — ${x.comment}`,
        });
      });
    data.lessons
      .filter((l) => !lessonsDone.has(l.id))
      .forEach((l) =>
        waiting.push({
          t: { key: `l-${l.id}`, kind: "office_hours", held_on: l.lesson_date, topic: l.title === "Office hours" ? "" : l.title, duration: String(l.duration_min), group_id: l.group_id, student_ids: l.student_ids ?? [], extra_id: null, lesson_id: l.id },
          title: `${fmtDay(l.lesson_date)} · ${groupName(l.group_id)}`,
          hint: l.title || "Office hours",
        }),
      );
  }

  const months = [...new Set((data?.reports ?? []).map((r) => r.held_on.slice(0, 7)))];
  const shown = (data?.reports ?? []).filter((r) => !month || r.held_on.startsWith(month));
  const total = shown.reduce((a, r) => a + r.duration_min, 0);
  const inGroup = target ? (data?.groups.roster ?? []).filter((r) => r.group_id === target.group_id) : [];

  return (
    <RequireAuth role={["admin", "staff"]} allow={canRunExtra}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
            <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Office hours</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">Отчёт о каждом проведённом office hours и доп. занятии: дата, тема, длительность и общая обратная связь.</p>
          </div>
          {!target ? (
            <Button type="button" onClick={() => open(blank())}>
              + Отчёт
            </Button>
          ) : null}
        </div>

        {msg ? (
          <p role="status" className={`rounded-2xl border px-4 py-2.5 text-sm ${msg.ok ? "border-gold/30 bg-gold/10 text-navy" : "border-burgundy/30 bg-burgundy/10 text-burgundy"}`}>
            {msg.text}
          </p>
        ) : null}

        {!data ? (
          !msg ? <p className="text-muted">Загрузка…</p> : null
        ) : (
          <>
            {target ? (
              <section id="oh-form" aria-label="Отчёт" className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
                <h3 className="mb-3 text-lg text-navy">{target.report ? "Изменить отчёт" : "Новый отчёт"}</h3>
                <SessionReportForm
                  key={target.key}
                  draftKey={`oh-${target.key}`}
                  today={today}
                  submitLabel={target.report ? "Сохранить" : "Сохранить отчёт"}
                  initial={{ held_on: target.held_on, topic: target.topic, duration: target.duration, feedback: target.report?.feedback ?? "" }}
                  onCancel={() => setTarget(null)}
                  onSubmit={async (v) => {
                    const ok = await run(
                      () =>
                        saveSessionReport({
                          id: target.report?.id,
                          kind: target.kind,
                          ...v,
                          group_id: target.group_id || null,
                          student_ids: target.student_ids,
                          extra_id: target.extra_id,
                          lesson_id: target.lesson_id,
                        }),
                      `Отчёт сохранён: ${SESSION_LABELS[target.kind]}, ${fmtDay(v.held_on)}`,
                    );
                    if (ok) {
                      forgetTarget();
                      setTarget(null);
                    }
                    return ok;
                  }}
                >
                  <div className="sm:col-span-2">
                    <Label htmlFor="oh-kind">Вид</Label>
                    <Select id="oh-kind" value={target.kind} disabled={Boolean(target.extra_id || target.lesson_id)} onChange={(e) => setTarget({ ...target, kind: e.target.value as SessionKind })}>
                      <option value="office_hours">Office hours</option>
                      <option value="extra">Доп. занятие</option>
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="oh-group">Группа</Label>
                    <Select id="oh-group" value={target.group_id} disabled={Boolean(target.extra_id || target.lesson_id)} onChange={(e) => setTarget({ ...target, group_id: e.target.value, student_ids: [] })}>
                      <option value="">Разные группы</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {inGroup.length ? (
                    <div className="sm:col-span-6">
                      <Label>Кто был (по желанию)</Label>
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Кто был">
                        {inGroup.map((s) => {
                          const on = target.student_ids.includes(s.student_id);
                          return (
                            <button
                              key={s.student_id}
                              type="button"
                              aria-pressed={on}
                              onClick={() => setTarget({ ...target, student_ids: on ? target.student_ids.filter((x) => x !== s.student_id) : [...target.student_ids, s.student_id] })}
                              className={`rounded-full border px-3 py-1.5 text-sm text-navy ${on ? "border-gold bg-gold/20 font-semibold" : "border-navy/15 hover:border-gold"}`}
                            >
                              {on ? "✓ " : ""}
                              {s.full_name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </SessionReportForm>
              </section>
            ) : null}

            {waiting.length ? (
              <section aria-label="Ждут отчёта" className="rounded-3xl border border-gold/40 bg-gold/[0.07] px-5 py-5 sm:px-6">
                <h3 className="text-lg text-navy">Ждут отчёта · {waiting.length}</h3>
                <p className="mt-1 text-sm text-muted">Эти занятия уже прошли, а отчёта нет.</p>
                <ul className="mt-3 divide-y divide-navy/10">
                  {waiting.map((w) => (
                    <li key={w.t.key} className="flex flex-wrap items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1 basis-64 text-sm">
                        <span className="block text-navy">
                          <b style={{ color: COLOR[w.t.kind] }}>{SESSION_LABELS[w.t.kind]}</b> · {w.title}
                        </span>
                        <span className="line-clamp-2 block text-xs text-muted">{w.hint}</span>
                      </span>
                      <Button type="button" variant="secondary" onClick={() => open(w.t)}>
                        Написать отчёт
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-label="Отчёты" className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg text-navy">
                  Проведено: {shown.length}
                  {total ? <span className="ml-2 text-sm text-muted">всего {fmtDuration(total)}</span> : null}
                </h3>
                {months.length > 1 ? (
                  <Select aria-label="Месяц" value={month} onChange={(e) => setMonth(e.target.value)} className="!w-52">
                    <option value="">Всё время</option>
                    {months.map((m) => (
                      <option key={m} value={m}>
                        {monthLabel(m)}
                      </option>
                    ))}
                  </Select>
                ) : null}
              </div>
              {!shown.length ? (
                <p className="mt-3 text-sm text-muted">Отчётов пока нет.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[820px] text-sm">
                    <thead>
                      <tr className="border-b border-navy/10 text-left text-xs text-muted">
                        <th className="w-28 py-2 pr-4 font-semibold">Дата</th>
                        <th className="w-56 py-2 pr-4 font-semibold">Вид, группа</th>
                        <th className="w-72 py-2 pr-4 font-semibold">Тема</th>
                        <th className="w-28 py-2 pr-4 font-semibold">Длительность</th>
                        <th className="py-2 pr-4 font-semibold">Общая обратная связь</th>
                        <th className="w-24 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r) => (
                        <tr key={r.id} className="border-b border-navy/[0.07] align-top last:border-b-0">
                          <td className="whitespace-nowrap py-3 pr-4 text-navy">{fmtDay(r.held_on)}</td>
                          <td className="py-3 pr-4">
                            <b style={{ color: COLOR[r.kind] }}>{SESSION_LABELS[r.kind]}</b>
                            <span className="block text-navy">{groupName(r.group_id) || "Разные группы"}</span>
                            {r.student_ids.length ? <span className="block text-xs text-muted">{r.student_ids.map(studentName).join(", ")}</span> : null}
                          </td>
                          <td className="py-3 pr-4 text-navy">{r.topic}</td>
                          <td className="whitespace-nowrap py-3 pr-4 text-navy">{fmtDuration(r.duration_min)}</td>
                          <td className="whitespace-pre-wrap py-3 pr-4 text-navy">
                            {r.feedback || <span className="text-muted">—</span>}
                            <span className="mt-1 block text-xs text-muted">{(r.created_by && data.names.get(r.created_by)) || ""}</span>
                          </td>
                          <td className="py-3 text-right">
                            {r.created_by === user?.id || isHead(user) ? (
                              <span className="flex flex-col items-end gap-1 text-xs">
                                <button
                                  type="button"
                                  className="text-gold hover:underline"
                                  onClick={() =>
                                    open({ key: `r-${r.id}`, report: r, kind: r.kind, held_on: r.held_on, topic: r.topic, duration: String(r.duration_min), group_id: r.group_id ?? "", student_ids: r.student_ids, extra_id: r.extra_id, lesson_id: r.lesson_id })
                                  }
                                >
                                  Изменить
                                </button>
                                <button
                                  type="button"
                                  className="text-burgundy hover:underline"
                                  onClick={() => {
                                    if (window.confirm("Удалить отчёт?")) void run(() => deleteSessionReport(r.id), "Отчёт удалён");
                                  }}
                                >
                                  Удалить
                                </button>
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </RequireAuth>
  );
}
