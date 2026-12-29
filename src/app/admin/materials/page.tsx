"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Field";
import { MaterialsShell } from "@/components/materials/MaterialTabs";
import { canOpenGroups } from "@/lib/staff";
import { useDraft } from "@/lib/draft";
import { createClient } from "@/lib/supabase/client";
import { addDays, hhmm, isoDate } from "@/lib/lessons";
import { fmtDeadline } from "@/lib/hw-site";
import { SAT_COLORS } from "@/lib/sat-colors";
import {
  FILE_LABEL,
  loadBaseLessons,
  loadBases,
  loadGroupMaterials,
  loadGroupPlans,
  MODE_LABEL,
  openLessonMaterial,
  saveGroupPlan,
  setLessonMaterial,
  SUBJECT_LABEL,
  type BaseLesson,
  type GroupMaterialRow,
  type GroupPlan,
  type MaterialBase,
  type OpenMode,
  type Subject,
} from "@/lib/materials";

const outline = "inline-flex min-h-11 items-center rounded-full border border-navy/15 px-4 text-sm text-navy hover:border-gold disabled:opacity-50";
const SUBJECTS: Subject[] = ["verbal", "math"];

export default function GroupMaterialsPage() {
  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <MaterialsShell active="/admin/materials">
        <GroupMaterials />
      </MaterialsShell>
    </RequireAuth>
  );
}

function GroupMaterials() {
  const today = isoDate(new Date());
  const [groups, setGroups] = useState<{ id: string; name: string }[] | null>(null);
  const [groupId, setGroupId] = useDraft<string>("mat:group", "");
  const [bases, setBases] = useState<MaterialBase[]>([]);
  const [plans, setPlans] = useState<GroupPlan[]>([]);
  const [baseLessons, setBaseLessons] = useState<Record<string, BaseLesson[]>>({});
  const [rows, setRows] = useState<GroupMaterialRow[] | null>(null);
  const [past, setPast] = useState(14);
  const [ahead, setAhead] = useState(false);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const group = groups?.find((g) => g.id === groupId) ?? groups?.[0] ?? null;
  const gid = group?.id;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const supabase = createClient();
        const [mine, all, b, p] = await Promise.all([
          supabase.rpc("my_sat_groups"),
          supabase.from("groups").select("id, name").eq("course_id", "sat").eq("archived", false).order("name"),
          loadBases(),
          loadGroupPlans(),
        ]);
        const allowed = new Set(((mine.data as string[] | null) ?? []).map(String));
        const lessons = Object.fromEntries(await Promise.all(b.map(async (x) => [x.id, await loadBaseLessons(x.id)] as const)));
        if (cancelled) return;
        setGroups(((all.data as { id: string; name: string }[]) ?? []).filter((g) => allowed.has(g.id)));
        setBases(b);
        setPlans(p);
        setBaseLessons(lessons);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!gid) return;
    try {
      await createClient().rpc("ensure_lessons", { p_from: addDays(today, -past), p_to: addDays(today, 28) });
      const [r, p] = await Promise.all([loadGroupMaterials(gid, addDays(today, -past), addDays(today, 28)), loadGroupPlans()]);
      setRows(r);
      setPlans(p);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [gid, past, today]);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(done);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      await reload();
      setBusy(false);
    }
  };

  const planOf = (s: Subject) => plans.find((p) => p.group_id === gid && p.subject === s) ?? null;
  const numberOf = (materialId: string | null) => {
    for (const list of Object.values(baseLessons)) {
      const i = list.findIndex((l) => l.id === materialId);
      if (i >= 0) return i + 1;
    }
    return null;
  };

  if (!groups) return error ? <p className="text-sm text-burgundy" role="alert">{error}</p> : <p className="text-muted">Загрузка…</p>;
  if (!group) return <p className="text-sm text-muted">У вас нет групп SAT.</p>;

  // занятия предмета, у которого ещё нет ни одной базы, не показываем: выбрать всё равно нечего
  const choicesOf = (s: Subject) => baseLessons[planOf(s)?.base_id ?? ""] ?? bases.filter((b) => b.subject === s).flatMap((b) => baseLessons[b.id] ?? []);
  const visible = (rows ?? []).filter((r) => r.material_id || choicesOf(r.subject).length);
  const all = [...new Set(visible.map((r) => r.lesson_date))].sort((a, b) => b.localeCompare(a));
  // впереди — два ближайших дня, остальные по кнопке: сегодняшний урок не уезжает вниз
  const future = all.filter((d) => d > today);
  const dates = ahead ? all : all.filter((d) => d <= today || future.slice(-2).includes(d));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Группа">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={g.id === gid}
            onClick={() => {
              setGroupId(g.id);
              setRows(null);
              setEditing(null);
            }}
            className={`min-h-11 rounded-full border px-4 text-sm ${g.id === gid ? "border-gold bg-gold font-semibold text-gold-ink" : "border-navy/15 text-navy hover:border-gold"}`}
          >
            {g.name}
          </button>
        ))}
      </div>
      {error ? <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy" role="alert">{error}</p> : null}
      {notice ? <p className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold" role="status">{notice}</p> : null}

      <section className="sp-glass rounded-3xl border px-4 py-4 sm:px-6" aria-label="Что выдано группе">
        <h3 className="text-base font-semibold text-navy">Какая база выдана группе</h3>
        {!bases.length ? (
          <p className="mt-2 text-sm text-muted">
            Баз пока нет.{" "}
            <Link href="/admin/materials/base" className="font-semibold text-gold hover:underline">
              Создать базу и загрузить уроки →
            </Link>
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {SUBJECTS.map((s) => {
              const p = planOf(s);
              const b = bases.find((x) => x.id === p?.base_id);
              return (
                <div key={s} className="min-w-0 rounded-2xl border border-navy/10 bg-white px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="min-w-0 text-sm text-navy">
                      <span className="font-semibold" style={{ color: SAT_COLORS[s] }}>
                        {SUBJECT_LABEL[s]}
                      </span>{" "}
                      {b ? b.name : "не выдана"}
                      {p ? <span className="block text-xs text-muted">ученикам открывается {MODE_LABEL[p.open_mode]}</span> : null}
                    </p>
                    {editing === s ? null : (
                      <button type="button" onClick={() => setEditing(s)} className={outline} disabled={!bases.some((x) => x.subject === s)}>
                        {p ? "Изменить" : "Выдать базу"}
                      </button>
                    )}
                  </div>
                  {!bases.some((x) => x.subject === s) ? <p className="mt-1 text-xs text-muted">Базы {SUBJECT_LABEL[s]} ещё нет.</p> : null}
                  {editing === s ? (
                    <PlanForm
                      key={gid + s}
                      subject={s}
                      plan={p}
                      bases={bases.filter((x) => x.subject === s)}
                      lessons={baseLessons}
                      today={today}
                      busy={busy}
                      onCancel={() => setEditing(null)}
                      onSave={(v) =>
                        void run(async () => {
                          await saveGroupPlan({ groupId: group.id, subject: s, ...v });
                          setEditing(null);
                        }, v.baseId ? `${SUBJECT_LABEL[s]}: база выдана группе ${group.name}` : `${SUBJECT_LABEL[s]}: база убрана, уже открытые уроки остались`)
                      }
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {rows === null ? <p className="text-muted">Загрузка…</p> : null}
      {future.length > 2 ? (
        <button type="button" onClick={() => setAhead((v) => !v)} className={outline}>
          {ahead ? "Свернуть следующие недели" : `Показать следующие недели (${future.length - 2})`}
        </button>
      ) : null}
      {dates.map((date) => {
        const list = visible.filter((r) => r.lesson_date === date);
        return (
          <section key={date} className={`sp-glass rounded-3xl border px-4 py-4 sm:px-6 ${date === today ? "!border-gold" : ""}`} aria-label={`Уроки ${date}`}>
            <h3 className="text-lg font-semibold text-navy">
              {new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" })}
              {date === today ? <span className="ml-2 text-sm text-gold">сегодня</span> : null}
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {[...list].sort((a, b) => b.subject.localeCompare(a.subject)).map((r) => (
                <LessonCard key={r.lesson_id} r={r} no={numberOf(r.material_id)} choices={choicesOf(r.subject)} busy={busy} run={run} />
              ))}
            </div>
          </section>
        );
      })}
      {rows && !rows.length ? <p className="text-sm text-muted">В расписании группы нет занятий Verbal и Math за эти недели.</p> : null}
      {bases.length ? (
        <button type="button" onClick={() => setPast((x) => x + 28)} className={outline}>
          Показать более ранние уроки
        </button>
      ) : null}
    </div>
  );
}

function PlanForm({
  subject,
  plan,
  bases,
  lessons,
  today,
  busy,
  onSave,
  onCancel,
}: {
  subject: Subject;
  plan: GroupPlan | null;
  bases: MaterialBase[];
  lessons: Record<string, BaseLesson[]>;
  today: string;
  busy: boolean;
  onSave: (v: { baseId: string | null; startId: string | null; from: string; mode: OpenMode }) => void;
  onCancel: () => void;
}) {
  const [baseId, setBaseId] = useState(plan?.base_id ?? bases[0]?.id ?? "");
  const [startId, setStartId] = useState(plan?.start_id ?? "");
  const [from, setFrom] = useState(plan?.starts_on ?? today);
  const [mode, setMode] = useState<OpenMode>(plan?.open_mode ?? "start");
  const list = lessons[baseId] ?? [];
  const id = `plan-${subject}`;
  return (
    <div className="mt-3 space-y-3 border-t border-navy/10 pt-3" role="group" aria-label={`Выдать ${SUBJECT_LABEL[subject]}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-base`}>База</Label>
          <Select id={`${id}-base`} value={baseId} onChange={(e) => { setBaseId(e.target.value); setStartId(""); }}>
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({(lessons[b.id] ?? []).length})
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={`${id}-mode`}>Открывать ученикам</Label>
          <Select id={`${id}-mode`} value={mode} onChange={(e) => setMode(e.target.value as OpenMode)}>
            <option value="start">в начале занятия</option>
            <option value="end">после занятия</option>
            <option value="manual">вручную, сам нажму «Открыть»</option>
          </Select>
        </div>
        <div>
          <Label htmlFor={`${id}-from`}>Начиная с даты</Label>
          <Input id={`${id}-from`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-start`}>На эту дату — урок</Label>
          <Select id={`${id}-start`} value={startId} onChange={(e) => setStartId(e.target.value)}>
            <option value="">1. {list[0]?.topic || "первый урок"}</option>
            {list.slice(1).map((l, i) => (
              <option key={l.id} value={l.id}>
                {i + 2}. {l.topic || "Без темы"}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p className="text-xs text-muted">Дальше уроки сами встанут на занятия {SUBJECT_LABEL[subject]} по порядку. Отменённое занятие пропускается, тема переходит на следующее. Домашка открывается после занятия.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={busy || !baseId || !from} onClick={() => onSave({ baseId, startId: startId || null, from, mode })}>
          {plan ? "Сохранить" : "Выдать группе"}
        </Button>
        <button type="button" onClick={onCancel} className={outline}>
          Отмена
        </button>
        {plan ? (
          <button
            type="button"
            disabled={busy}
            className="px-2 text-xs text-burgundy hover:underline"
            onClick={() => {
              if (window.confirm("Убрать базу у группы? Уже открытые уроки останутся у учеников, следующие не появятся.")) onSave({ baseId: null, startId: null, from, mode });
            }}
          >
            убрать у группы
          </button>
        ) : null}
      </div>
    </div>
  );
}

function LessonCard({ r, no, choices, busy, run }: { r: GroupMaterialRow; no: number | null; choices: BaseLesson[]; busy: boolean; run: (fn: () => Promise<void>, done: string) => Promise<void> }) {
  const [change, setChange] = useState(false);
  const cancelled = r.status === "cancelled";
  const color = SAT_COLORS[r.subject];
  const state = cancelled
    ? "занятие отменено, тема перешла на следующее"
    : !r.material_id
      ? r.no_material
        ? "без материалов"
        : "урок из базы не выбран"
      : r.is_open
        ? r.early
          ? "открыт раньше занятия"
          : "открыт ученикам"
        : r.opens_at
          ? `ученики не видят · откроется ${fmtDeadline(r.opens_at)}`
          : "ученики не видят · откройте вручную";
  return (
    <article className={`min-w-0 rounded-2xl border border-navy/10 bg-white px-4 py-3 ${cancelled ? "opacity-60" : ""}`} aria-label={`${SUBJECT_LABEL[r.subject]} ${r.lesson_date}`}>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-semibold" style={{ color }}>
          {SUBJECT_LABEL[r.subject]}
          {no ? ` · урок ${no}` : ""} <span className="font-normal text-muted">{hhmm(r.starts_at)}</span>
        </span>
        <span className={`text-xs ${r.is_open && !cancelled ? "font-semibold text-emerald-700" : "text-muted"}`}>{state}</span>
      </p>
      {r.material_id && !cancelled ? (
        <>
          <h4 className="mt-1 break-words text-base font-semibold text-navy">{r.topic || "Без темы"}</h4>
          <p className="text-sm text-muted">
            {[...new Set(r.files.map((f) => FILE_LABEL[f.kind]))].join(" · ") || "файлов нет"}
            {r.hw_test_id ? (r.hw_ready ? " · домашка" : " · домашка не проверена") : " · домашки нет"}
          </p>
        </>
      ) : null}
      {r.assignment_id && r.hw_opens_at && new Date(r.hw_opens_at) <= new Date() ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-gold/[0.08] px-3 py-2">
          <p className="min-w-[12rem] flex-1 text-sm text-navy">
            <span className="font-semibold">
              Сдали {r.submitted} из {r.students}
              {r.avg_pct !== null ? ` · в среднем ${r.avg_pct}%` : ""}
            </span>
            <span className="block text-xs text-muted">
              срок {fmtDeadline(r.hw_closes_at)}
              {r.hard?.length ? <span className="text-burgundy"> · чаще ошибаются в № {r.hard.join(", ")}</span> : null}
            </span>
          </p>
          <Link href={`/admin/sat-homework/${r.hw_test_id}`} className={outline}>
            Ошибки учеников
          </Link>
        </div>
      ) : null}
      {!cancelled ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {r.material_id && !r.is_open ? (
            <button type="button" disabled={busy} onClick={() => void run(() => openLessonMaterial(r.lesson_id, true), "Урок открыт ученикам")} className={outline}>
              Открыть сейчас
            </button>
          ) : null}
          {r.early && r.is_open && new Date(`${r.lesson_date}T${hhmm(r.starts_at)}:00+05:00`) > new Date() ? (
            <button type="button" disabled={busy} onClick={() => void run(() => openLessonMaterial(r.lesson_id, false), "Урок закрыт до занятия")} className={outline}>
              Закрыть обратно
            </button>
          ) : null}
          {change ? (
            <Select
              aria-label="Урок на это занятие"
              defaultValue=""
              disabled={busy}
              className="!w-72 max-w-full"
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                setChange(false);
                void run(() => setLessonMaterial(r.lesson_id, v === "auto" || v === "none" ? v : "pin", v === "auto" || v === "none" ? null : v), "Готово. Следующие уроки идут по порядку после этого.");
              }}
            >
              <option value="">Какой урок поставить?</option>
              {r.pinned ? <option value="auto">Как в плане</option> : null}
              <option value="none">Без материалов</option>
              {choices.map((l, i) => (
                <option key={l.id} value={l.id}>
                  {i + 1}. {l.topic || "Без темы"}
                </option>
              ))}
            </Select>
          ) : (
            <button type="button" disabled={busy || !choices.length} onClick={() => setChange(true)} className={outline}>
              {r.material_id ? "Сменить урок" : "Выбрать урок"}
            </button>
          )}
        </div>
      ) : null}
    </article>
  );
}
