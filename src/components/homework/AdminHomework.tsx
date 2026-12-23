"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { useStudents } from "@/context/StudentsContext";
import { HomeworkBlock } from "@/components/homework/HomeworkBlock";
import { todayLocal } from "@/lib/api-client";
import {
  assignHomework,
  cleanUrl,
  deleteAssignment,
  deleteTemplate,
  fmtDue,
  HW_MARK_LABELS,
  HW_SECTION_LABELS,
  HW_STATUS_LABELS,
  isOverdue,
  loadBoard,
  nextSaturday,
  notifyHomeworkChanged,
  onHomeworkChanged,
  saveGroup,
  saveTemplate,
  setStudentGroup,
  updateAssignment,
  type HwAssignment,
  type HwBoard,
  type HwItem,
  type HwSection,
  type HwTemplate,
} from "@/lib/homework";

type Tab = "students" | "tasks" | "groups";

export function AdminHomework() {
  const { students, loading } = useStudents();
  const [board, setBoard] = useState<HwBoard | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("students");
  const [creating, setCreating] = useState(false);
  const [groupFilter, setGroupFilter] = useState("");
  const [debtOnly, setDebtOnly] = useState(false);
  const [studentId, setStudentId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setBoard(await loadBoard());
      setError("");
    } catch (e) {
      console.error(e);
      setError("Не удалось загрузить домашку. Обновите страницу.");
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      void loadBoard().then(
        (b) => !cancelled && setBoard(b),
        (e) => {
          console.error(e);
          if (!cancelled) setError("Не удалось загрузить домашку. Обновите страницу.");
        },
      );
    load();
    // оценили задание у ученика — счётчики в списке обновляются
    const off = onHomeworkChanged(load);
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const nameOf = useMemo(() => {
    const m = new Map(students.map((s) => [s.id, `${s.lastName} ${s.firstName}`.trim()]));
    return (id: string) => m.get(id) ?? "Ученик";
  }, [students]);

  // ученики менторства (есть действующее зачисление), по алфавиту
  const roster = useMemo(() => {
    if (!board) return [];
    return students
      .filter((s) => board.memberOf.has(s.id) && s.status !== "paused")
      .map((s) => ({ id: s.id, name: `${s.lastName} ${s.firstName}`.trim(), className: s.className, group: board.memberOf.get(s.id) ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }, [board, students]);

  // без сдач тех, кто ушёл из менторства
  const current = useMemo(() => {
    if (!board) return null;
    const known = new Set(students.map((s) => s.id));
    return { ...board, items: board.items.filter((i) => known.has(i.student_id)) };
  }, [board, students]);

  const groups = (board?.groups ?? []).filter((g) => !g.archived);

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Раздел" className="inline-flex rounded-full border border-white/10 bg-white/[0.03] p-0.5 text-sm">
        {(
          [
            ["students", "По ученикам"],
            ["tasks", "По заданиям"],
            ["groups", "Группы менторства"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-full px-4 py-1.5 font-medium transition ${tab === id ? "bg-gold text-gold-ink" : "text-muted hover:text-navy"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? <p className="text-sm text-burgundy">{error}</p> : null}
      {!board ? <p className="text-sm text-muted">Загрузка…</p> : null}

      {board && tab === "groups" ? <GroupsTab board={board} roster={roster} onChanged={reload} /> : null}

      {board && current && tab !== "groups" ? (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Button type="button" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
              {creating ? "Закрыть" : "+ Новое задание"}
            </Button>
            <div className="min-w-44">
              <Label>Группа</Label>
              <Select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Фильтр по группе">
                <option value="">Все ученики</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm text-navy">
              <input type="checkbox" checked={debtOnly} onChange={(e) => setDebtOnly(e.target.checked)} />
              Только с долгами
            </label>
          </div>

          {creating ? (
            <AssignForm
              board={board}
              roster={roster}
              onDone={async () => {
                setCreating(false);
                await reload();
                notifyHomeworkChanged();
              }}
              onTemplatesChanged={reload}
            />
          ) : null}

          {groups.length === 0 ? (
            <p className="rounded-2xl border border-gold/25 bg-gold/[0.05] px-4 py-3 text-sm text-navy">
              Групп менторства пока нет. Создайте «1 гр», «2 гр», «3 гр» во вкладке «Группы менторства» и распределите учеников —
              тогда задание можно будет дать всей группе одним нажатием.
            </p>
          ) : null}

          {tab === "students" ? (
            <StudentsView board={board} roster={roster} groupFilter={groupFilter} debtOnly={debtOnly} selected={studentId} onSelect={setStudentId} />
          ) : loading ? null : (
            <AssignmentList board={current} nameOf={nameOf} groupFilter={groupFilter} debtOnly={debtOnly} onChanged={reload} />
          )}
        </>
      ) : null}
    </div>
  );
}

// ---------- Назначить ----------

type RosterRow = { id: string; name: string; className: string; group: string | null };

function AssignForm({
  board,
  roster,
  onDone,
  onTemplatesChanged,
}: {
  board: HwBoard;
  roster: RosterRow[];
  onDone: () => Promise<void>;
  onTemplatesChanged: () => Promise<void>;
}) {
  const today = todayLocal();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [resource, setResource] = useState("");
  const [section, setSection] = useState<HwSection>("none");
  const [due, setDue] = useState(nextSaturday(today));
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [pickStudents, setPickStudents] = useState(false);
  const [asTemplate, setAsTemplate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const groups = board.groups.filter((g) => !g.archived);

  const recipients = useMemo(() => {
    const set = new Set(studentIds);
    roster.forEach((r) => r.group && groupIds.includes(r.group) && set.add(r.id));
    return set.size;
  }, [roster, groupIds, studentIds]);

  const pickTemplate = (t: HwTemplate) => {
    setTitle(t.title);
    setDescription(t.description);
    setResource(t.resource_url);
    setSection(t.section);
  };

  const submit = async () => {
    const url = resource.trim() ? cleanUrl(resource) : "";
    if (url === null) {
      setErr("Ссылка на материал не похожа на адрес сайта");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await assignHomework({ title, description, resourceUrl: url, section, due, groupIds, studentIds });
      if (asTemplate) await saveTemplate({ title: title.trim(), description: description.trim(), resource_url: url, section });
      await onDone();
    } catch (e) {
      console.error(e);
      setErr(e instanceof Error && e.message.includes("Выберите") ? "Выберите группу или учеников" : "Не удалось назначить. Попробуйте ещё раз.");
      setBusy(false);
    }
  };

  const shown = roster.filter((r) => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <section className="sp-glass space-y-5 rounded-3xl border px-5 py-5 sm:px-6" aria-label="Новое задание">
      {/* 1. Что сделать */}
      <div>
        <p className="mb-1.5 text-sm font-medium text-navy">1. Что сделать</p>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: эссе 250–300 слов на тему из 100 тем" aria-label="Название задания" />
        {board.templates.length ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-xs text-muted">или готовое:</span>
            {board.templates.map((t) => (
              <button key={t.id} type="button" onClick={() => pickTemplate(t)} className="rounded-full border border-white/10 px-3 py-1 text-navy hover:border-gold/60 hover:text-gold">
                {t.title}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* 2. Кому */}
      <div>
        <p className="mb-1.5 text-sm font-medium text-navy">2. Кому</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {groups.map((g) => {
            const on = groupIds.includes(g.id);
            const n = roster.filter((r) => r.group === g.id).length;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={on}
                onClick={() => setGroupIds((prev) => (on ? prev.filter((x) => x !== g.id) : [...prev, g.id]))}
                className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${on ? "border-gold bg-gold text-gold-ink" : "border-white/15 text-navy hover:border-gold/60"}`}
              >
                {g.name} · {n}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setPickStudents((v) => !v)}
            aria-expanded={pickStudents}
            className="rounded-full border border-dashed border-white/20 px-4 py-1.5 text-sm text-muted hover:text-navy"
          >
            {studentIds.length ? `отдельные ученики · ${studentIds.length}` : "+ отдельные ученики"}
          </button>
        </div>
        {pickStudents ? (
          <div className="mt-2 rounded-2xl border border-white/10 p-3">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Поиск по имени" aria-label="Поиск ученика" />
            <ul className="mt-2 grid max-h-56 gap-x-4 overflow-y-auto pr-1 text-sm sm:grid-cols-2">
              {shown.map((r) => {
                const viaGroup = Boolean(r.group && groupIds.includes(r.group));
                return (
                  <li key={r.id}>
                    <label className={`flex items-center gap-2 rounded-lg px-2 py-1 ${viaGroup ? "text-muted" : "text-navy hover:bg-white/[0.04]"}`}>
                      <input
                        type="checkbox"
                        checked={viaGroup || studentIds.includes(r.id)}
                        disabled={viaGroup}
                        onChange={(e) => setStudentIds((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)))}
                      />
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      <span className="text-xs text-muted">{groups.find((g) => g.id === r.group)?.name ?? ""}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>

      {/* 3. Срок */}
      <div>
        <p className="mb-1.5 text-sm font-medium text-navy">3. Срок</p>
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="!w-auto" aria-label="Срок" />
      </div>

      <details className="group text-sm">
        <summary className="cursor-pointer list-none text-muted hover:text-navy [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">▸</span><span className="hidden group-open:inline">▾</span> Пояснение, ссылка на материал, раздел сайта (необязательно)
        </summary>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <Label>Пояснение</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Что именно сделать и как сдать" className="min-h-20" aria-label="Пояснение" />
          </div>
          <div className="space-y-3">
            <div>
              <Label>Материал (ссылка)</Label>
              <Input value={resource} onChange={(e) => setResource(e.target.value)} placeholder="Презентация, статья, видео" aria-label="Материал" />
            </div>
            <div>
              <Label>Раздел сайта (у ученика будет кнопка «Открыть»)</Label>
              <Select value={section} onChange={(e) => setSection(e.target.value as HwSection)} aria-label="Раздел сайта">
                {(Object.keys(HW_SECTION_LABELS) as HwSection[]).map((k) => (
                  <option key={k} value={k}>
                    {HW_SECTION_LABELS[k]}
                  </option>
                ))}
              </Select>
            </div>
            <label className="flex items-center gap-2 text-navy">
              <input type="checkbox" checked={asTemplate} onChange={(e) => setAsTemplate(e.target.checked)} />
              Сохранить в готовые задания
            </label>
          </div>
        </div>
        {board.templates.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted">Убрать из готовых:</span>
            {board.templates.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-label={`Удалить шаблон ${t.title}`}
                className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-muted hover:text-burgundy"
                onClick={async () => {
                  if (!window.confirm(`Убрать «${t.title}» из готовых заданий?`)) return;
                  await deleteTemplate(t.id);
                  await onTemplatesChanged();
                }}
              >
                {t.title} ✕
              </button>
            ))}
          </div>
        ) : null}
      </details>

      <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.06] pt-4">
        <Button type="button" disabled={busy || !title.trim() || recipients === 0} onClick={submit}>
          {busy ? "Назначаю…" : recipients ? `Назначить · ${recipients} ${recipients === 1 ? "ученику" : "ученикам"}` : "Назначить"}
        </Button>
        {!title.trim() ? <span className="text-xs text-muted">Напишите, что сделать</span> : recipients === 0 ? <span className="text-xs text-muted">Выберите группу или учеников</span> : null}
        {err ? <p className="text-sm text-burgundy">{err}</p> : null}
      </div>
    </section>
  );
}

// ---------- По ученикам ----------

function plural(n: number, one: string, few: string, many: string) {
  const d = n % 10;
  const h = n % 100;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/** Список учеников со счётчиками; нажали на ученика — рядом его домашка, её можно сразу оценить. */
function StudentsView({
  board,
  roster,
  groupFilter,
  debtOnly,
  selected,
  onSelect,
}: {
  board: HwBoard;
  roster: RosterRow[];
  groupFilter: string;
  debtOnly: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const today = todayLocal();
  const rows = roster
    .filter((r) => !groupFilter || r.group === groupFilter)
    .map((r) => {
      const open = board.items.filter((i) => i.student_id === r.id && i.mentor_mark !== "done");
      return {
        ...r,
        open: open.length,
        sent: open.filter((i) => i.status === "done" || i.status === "partial").length,
        overdue: open.filter((i) => isOverdue(i, today)).length,
        carried: open.filter((i) => i.carry_count > 0).length,
      };
    })
    .filter((r) => !debtOnly || r.overdue || r.carried);
  const current = rows.find((r) => r.id === selected) ?? null;

  if (!rows.length) return <p className="text-sm text-muted">{debtOnly ? "Долгов по домашке нет ✓" : "Учеников здесь пока нет."}</p>;

  return (
    <div className={current ? "grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start" : undefined}>
      <ul
        aria-label="Ученики"
        className={
          current
            ? "sp-glass hidden max-h-[80vh] space-y-0.5 overflow-y-auto rounded-3xl border p-1.5 lg:sticky lg:top-4 lg:block"
            : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
        }
      >
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onSelect(r.id)}
              aria-current={r.id === selected ? "true" : undefined}
              className={
                current
                  ? `w-full rounded-2xl px-3 py-2.5 text-left transition hover:bg-white/[0.04] ${r.id === selected ? "bg-white/[0.08]" : ""}`
                  : "sp-glass h-full w-full rounded-2xl border px-4 py-3.5 text-left transition hover:border-gold/60"
              }
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className={`truncate text-navy ${current ? "text-sm" : "font-medium"}`}>{r.name}</span>
                {r.className ? <span className="shrink-0 text-xs text-muted">{r.className}</span> : null}
              </span>
              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                <span className="text-muted">{r.open ? `${r.open} ${plural(r.open, "открытое", "открытых", "открытых")}` : "всё закрыто"}</span>
                {r.sent ? <span className="text-gold">ждёт оценки {r.sent}</span> : null}
                {r.overdue ? <span className="text-[#f3b8c3]">просрочено {r.overdue}</span> : null}
                {r.carried ? <span className="text-muted">перенесено {r.carried}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {current ? (
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <h3 className="text-xl text-navy">{current.name}</h3>
            <div className="flex flex-wrap gap-4 text-sm">
              <button type="button" onClick={() => onSelect(null)} className="text-gold hover:underline">
                ← Все ученики
              </button>
              <Link href={`/admin/students/${current.id}`} className="text-gold hover:underline">
                Карточка ученика →
              </Link>
            </div>
          </div>
          <HomeworkBlock key={current.id} studentId={current.id} mode="admin" standalone />
        </div>
      ) : null}
    </div>
  );
}

// ---------- Список заданий ----------

function AssignmentList({
  board,
  nameOf,
  groupFilter,
  debtOnly,
  onChanged,
}: {
  board: HwBoard;
  nameOf: (id: string) => string;
  groupFilter: string;
  debtOnly: boolean;
  onChanged: () => Promise<void>;
}) {
  const today = todayLocal();
  const byAssignment = useMemo(() => {
    const m = new Map<string, HwItem[]>();
    board.items.forEach((i) => m.set(i.assignment_id, [...(m.get(i.assignment_id) ?? []), i]));
    return m;
  }, [board.items]);

  const list = board.assignments
    .map((a) => {
      let items = byAssignment.get(a.id) ?? [];
      if (groupFilter) items = items.filter((i) => board.memberOf.get(i.student_id) === groupFilter);
      return { a, items };
    })
    .filter(({ items }) => items.length)
    .filter(({ items }) => !debtOnly || items.some((i) => isOverdue(i, today) || (i.mentor_mark !== "done" && i.carry_count > 0)));

  if (!list.length) {
    return <p className="text-sm text-muted">{board.assignments.length ? "Под фильтр ничего не попало." : "Заданий пока нет — нажмите «+ Новое задание»."}</p>;
  }
  return (
    <ul className="space-y-3">
      {list.map(({ a, items }) => (
        <AssignmentCard key={a.id} a={a} items={items} board={board} nameOf={nameOf} onChanged={onChanged} />
      ))}
    </ul>
  );
}

function AssignmentCard({
  a,
  items,
  board,
  nameOf,
  onChanged,
}: {
  a: HwAssignment;
  items: HwItem[];
  board: HwBoard;
  nameOf: (id: string) => string;
  onChanged: () => Promise<void>;
}) {
  const today = todayLocal();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const accepted = items.filter((i) => i.mentor_mark === "done").length;
  const sent = items.filter((i) => i.mentor_mark !== "done" && (i.status === "done" || i.status === "partial")).length;
  const overdue = items.filter((i) => isOverdue(i, today)).length;
  const groupNames = a.group_ids.map((id) => board.groups.find((g) => g.id === id)?.name).filter(Boolean);
  const pctAccepted = Math.round((100 * accepted) / items.length);
  const pctSent = Math.round((100 * sent) / items.length);

  return (
    <li className="sp-glass rounded-3xl border px-5 py-4" aria-label={a.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-navy">{a.title}</p>
          <p className="mt-0.5 text-xs text-muted">
            {groupNames.length ? `${groupNames.join(", ")} · ` : ""}
            {items.length} {items.length === 1 ? "ученик" : items.length < 5 ? "ученика" : "учеников"} · срок {fmtDue(a.due_date)}
            {a.section !== "none" ? ` · ${HW_SECTION_LABELS[a.section]}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-gold">сдали {sent + accepted} из {items.length}</span>
          {accepted ? <span className="text-emerald-300">принято {accepted}</span> : null}
          {overdue ? <span className="text-[#f3b8c3]">просрочено {overdue}</span> : null}
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-gold hover:underline" aria-expanded={open}>
            {open ? "Свернуть" : "Кто сдал"}
          </button>
        </div>
      </div>
      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="bg-emerald-400" style={{ width: `${pctAccepted}%` }} />
        <div className="bg-gold" style={{ width: `${pctSent}%` }} />
      </div>

      {open ? (
        <div className="mt-3 space-y-3">
          {a.description ? <p className="whitespace-pre-line text-sm text-navy/90">{a.description}</p> : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-[0.1em] text-muted">
                  <th className="py-1.5 pr-3 font-normal">Ученик</th>
                  <th className="py-1.5 pr-3 font-normal">Ученик отметил</th>
                  <th className="py-1.5 pr-3 font-normal">Приложено</th>
                  <th className="py-1.5 pr-3 font-normal">На встрече</th>
                </tr>
              </thead>
              <tbody>
                {[...items]
                  .sort((x, y) => nameOf(x.student_id).localeCompare(nameOf(y.student_id), "ru"))
                  .map((i) => {
                    const att = [i.links.length ? `ссылки ${i.links.length}` : "", i.files.length ? `файлы ${i.files.length}` : "", i.answer.trim() ? "ответ" : ""]
                      .filter(Boolean)
                      .join(", ");
                    return (
                      <tr key={i.id} className="border-t border-white/[0.06]">
                        <td className="py-2 pr-3">
                          <Link href={`/admin/students/${i.student_id}?tab=overview#sec-homework`} className="text-navy hover:text-gold">
                            {nameOf(i.student_id)}
                          </Link>
                        </td>
                        <td className={`py-2 pr-3 ${isOverdue(i, today) ? "text-[#f3b8c3]" : i.status === "done" ? "text-emerald-300" : "text-muted"}`}>
                          {isOverdue(i, today) ? "просрочено" : HW_STATUS_LABELS[i.status]}
                          {i.student_note.trim() ? <span className="ml-1 text-gold" title={i.student_note}>· вопрос</span> : null}
                        </td>
                        <td className="py-2 pr-3 text-muted">{att || "—"}</td>
                        <td className="py-2 pr-3 text-muted">
                          {i.mentor_mark ? HW_MARK_LABELS[i.mentor_mark] : "—"}
                          {i.carry_count && i.mentor_mark !== "done" ? <span className="ml-1 text-gold">· перенос {i.carry_count}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {editing ? (
            <EditAssignment a={a} onDone={async () => { setEditing(false); await onChanged(); }} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                Изменить
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={async () => {
                  if (!window.confirm(`Удалить задание «${a.title}» у всех учеников вместе со сдачами?`)) return;
                  await deleteAssignment(a.id);
                  await onChanged();
                }}
              >
                Удалить задание
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </li>
  );
}

function EditAssignment({ a, onDone }: { a: HwAssignment; onDone: () => Promise<void> }) {
  const [title, setTitle] = useState(a.title);
  const [description, setDescription] = useState(a.description);
  const [due, setDue] = useState(a.due_date ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-2 rounded-2xl border border-gold/30 p-3">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Название задания" />
      <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="min-h-16" aria-label="Пояснение" />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">Срок</span>
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="!w-auto" aria-label="Срок" />
        <Button
          type="button"
          disabled={busy || !title.trim()}
          onClick={async () => {
            setBusy(true);
            await updateAssignment(a.id, { title: title.trim(), description, due_date: due || null });
            await onDone();
          }}
        >
          Сохранить
        </Button>
        <Button type="button" variant="ghost" onClick={() => void onDone()}>
          Отмена
        </Button>
      </div>
    </div>
  );
}

// ---------- Группы менторства ----------

function GroupsTab({ board, roster, onChanged }: { board: HwBoard; roster: RosterRow[]; onChanged: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const groups = board.groups.filter((g) => !g.archived);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      await onChanged();
    } catch (e) {
      console.error(e);
      setErr("Не удалось сохранить. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="sp-glass space-y-3 rounded-3xl border px-5 py-5 sm:px-6" aria-label="Группы">
        <h3 className="text-lg text-navy">Группы</h3>
        <ul className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <li key={g.id} className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-sm text-navy">
              {g.name} · {roster.filter((r) => r.group === g.id).length}
              <button
                type="button"
                className="text-xs text-muted hover:text-gold"
                aria-label={`Переименовать ${g.name}`}
                onClick={() => {
                  const next = window.prompt("Новое название группы", g.name);
                  if (next && next.trim() && next.trim() !== g.name) void run(() => saveGroup(g.id, next));
                }}
              >
                ✎
              </button>
              <button
                type="button"
                className="text-xs text-muted hover:text-burgundy"
                aria-label={`Убрать группу ${g.name}`}
                onClick={() => {
                  if (window.confirm(`Убрать группу «${g.name}»? Ученики останутся без группы, задания у них сохранятся.`)) void run(() => saveGroup(g.id, g.name, true));
                }}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Например: 1 гр" className="!w-48" aria-label="Название новой группы" />
          <Button type="button" disabled={busy || !name.trim()} onClick={() => run(async () => { await saveGroup(null, name); setName(""); })}>
            Создать группу
          </Button>
        </div>
        {err ? <p className="text-sm text-burgundy">{err}</p> : null}
      </section>

      <section className="sp-glass rounded-3xl border px-5 py-5 sm:px-6" aria-label="Ученики по группам">
        <h3 className="text-lg text-navy">Ученики</h3>
        <p className="text-xs text-muted">Выберите группу каждому ученику — сохраняется сразу.</p>
        <ul className="mt-3 grid gap-x-6 gap-y-1 md:grid-cols-2">
          {roster.map((r) => (
            <li key={r.id} className="flex items-center gap-3 border-t border-white/[0.06] py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-navy">
                {r.name}
                {r.className ? <span className="ml-1 text-xs text-muted">{r.className}</span> : null}
              </span>
              <Select
                value={r.group ?? ""}
                disabled={busy}
                onChange={(e) => void run(() => setStudentGroup(r.id, e.target.value || null))}
                className="!w-40 shrink-0"
                aria-label={`Группа: ${r.name}`}
              >
                <option value="">без группы</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </li>
          ))}
        </ul>
        {!roster.length ? <p className="mt-2 text-sm text-muted">Учеников менторства не найдено.</p> : null}
      </section>
    </div>
  );
}
