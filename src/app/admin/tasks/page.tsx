"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { useAuth } from "@/context/AuthContext";
import { isHead } from "@/lib/staff";
import { useLive } from "@/lib/live";
import { isoDate } from "@/lib/lessons";
import {
  createTask,
  deleteTask,
  loadTasks,
  loadTeam,
  PRIORITY,
  TASK_COLUMNS,
  updateTask,
  type StaffTask,
  type TaskPriority,
  type TaskStatus,
  type TeamMember,
} from "@/lib/tasks";

type Filter = "all" | "mine" | "set";

function fmtShort(iso: string): string {
  return new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}
function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?"
  );
}

/** Задачи команды: руководитель и сотрудники ставят задачи по сайту и не только; кто задал, кому, к какому сроку. */
export default function TasksPage() {
  const { user } = useAuth();
  const [tasks, setTasks] = useState<StaffTask[] | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const today = isoDate(new Date());

  const reload = useCallback(async () => {
    try {
      const [t, m] = await Promise.all([loadTasks(), loadTeam()]);
      setTasks(t);
      setTeam(m);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);
  useLive(["staff_tasks"], () => void reload());

  const nameOf = useCallback((id: string | null) => (id ? (team.find((m) => m.user_id === id)?.full_name ?? "сотрудник") : ""), [team]);

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
      await reload();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    }
  };

  const shown = useMemo(() => {
    const list = tasks ?? [];
    if (filter === "mine") return list.filter((t) => t.assignee === user?.id);
    if (filter === "set") return list.filter((t) => t.created_by === user?.id);
    return list;
  }, [tasks, filter, user?.id]);
  // в колонке: срочные выше, потом по сроку, потом новые
  const rank: Record<TaskPriority, number> = { urgent: 0, normal: 1, low: 2 };
  const column = (s: TaskStatus) =>
    shown
      .filter((t) => t.status === s)
      .sort((a, b) =>
        s === "done"
          ? (b.done_at ?? "").localeCompare(a.done_at ?? "")
          : rank[a.priority] - rank[b.priority] || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || b.created_at.localeCompare(a.created_at),
      );
  const move = (t: StaffTask, status: TaskStatus) => {
    if (t.status === status) return;
    // сразу двигаем на экране, база догонит
    setTasks((prev) => (prev ? prev.map((x) => (x.id === t.id ? { ...x, status } : x)) : prev));
    void run(() => updateTask(t.id, { status }));
  };

  return (
    <RequireAuth role={["admin", "staff"]}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">Команда</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Задачи</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">Кто задал, кому и к какому сроку. Перетащите карточку в другую колонку или нажмите на неё, чтобы изменить.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["all", "Все"],
              ["mine", "Мои"],
              ["set", "Задал я"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition ${filter === id ? "border-gold bg-gold text-gold-ink" : "border-navy/15 text-navy hover:border-gold"}`}
            >
              {label}
              {tasks ? (
                <span className="ml-1.5 text-xs opacity-70">
                  {id === "all" ? tasks.filter((t) => t.status !== "done").length : tasks.filter((t) => t.status !== "done" && (id === "mine" ? t.assignee === user?.id : t.created_by === user?.id)).length}
                </span>
              ) : null}
            </button>
          ))}
          <Button type="button" className="ml-auto" onClick={() => setAdding((v) => !v)}>
            {adding ? "Отмена" : "+ Задача"}
          </Button>
        </div>

        {msg ? (
          <p role="status" className={`rounded-2xl border px-4 py-2.5 text-sm ${msg.ok ? "border-gold/30 bg-gold/10 text-navy" : "border-burgundy/30 bg-burgundy/10 text-burgundy"}`}>
            {msg.text}
          </p>
        ) : null}

        {adding ? (
          <TaskForm
            team={team}
            today={today}
            submitLabel="Создать задачу"
            onSubmit={async (v) => {
              if (await run(() => createTask(v), "Задача создана")) setAdding(false);
            }}
          />
        ) : null}

        {!tasks ? (
          <p className="text-muted">Загрузка…</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-3">
            {TASK_COLUMNS.map((c) => {
              const list = column(c.id);
              return (
                <section
                  key={c.id}
                  aria-label={c.label}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    const t = tasks.find((x) => x.id === dragId);
                    if (t) move(t, c.id);
                    setDragId(null);
                  }}
                  className={`flex min-h-[16rem] flex-col rounded-3xl border border-navy/10 bg-navy/[0.03] p-3 ${dragId ? "outline-dashed outline-1 outline-gold/40" : ""}`}
                >
                  <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold text-navy">
                    {c.label}
                    <span className="rounded-full bg-navy/[0.06] px-2 text-xs font-normal text-muted">{list.length}</span>
                  </h3>
                  <div className="space-y-2">
                    {list.map((t) => (
                      <TaskCard
                        key={t.id}
                        t={t}
                        today={today}
                        nameOf={nameOf}
                        open={openId === t.id}
                        onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                        onDragStart={() => setDragId(t.id)}
                        onDragEnd={() => setDragId(null)}
                        onMove={(s) => move(t, s)}
                        team={team}
                        canDelete={t.created_by === user?.id || isHead(user)}
                        onSave={async (v) => {
                          if (await run(() => updateTask(t.id, v), "Задача сохранена")) setOpenId(null);
                        }}
                        onDelete={async () => {
                          if (!window.confirm(`Удалить задачу «${t.title}»?`)) return;
                          await run(() => deleteTask(t.id), "Задача удалена");
                        }}
                      />
                    ))}
                    {!list.length ? <p className="px-1 py-6 text-center text-xs text-muted">Пусто</p> : null}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </RequireAuth>
  );
}

type FormValue = { title: string; description: string; priority: TaskPriority; assignee: string | null; due_on: string | null };

function TaskForm({ team, today, initial, submitLabel, onSubmit }: { team: TeamMember[]; today: string; initial?: FormValue; submitLabel: string; onSubmit: (v: FormValue) => Promise<void> }) {
  const [v, setV] = useState<FormValue>(initial ?? { title: "", description: "", priority: "normal", assignee: null, due_on: null });
  const [busy, setBusy] = useState(false);
  const id = initial ? "edit" : "new";
  return (
    <form
      className="sp-glass grid gap-3 rounded-3xl border px-5 py-4 sm:grid-cols-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!v.title.trim()) return;
        setBusy(true);
        await onSubmit(v);
        setBusy(false);
      }}
    >
      <div className="sm:col-span-6">
        <Label htmlFor={`${id}-title`}>Что сделать</Label>
        <Input id={`${id}-title`} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Например: добавить вкладку Partial для Fusion" required />
      </div>
      <div className="sm:col-span-6">
        <Label htmlFor={`${id}-desc`}>Подробности</Label>
        <Textarea id={`${id}-desc`} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} className="min-h-20" placeholder="Где, что именно, ссылка, скриншот…" />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={`${id}-who`}>Кто делает</Label>
        <Select id={`${id}-who`} value={v.assignee ?? ""} onChange={(e) => setV({ ...v, assignee: e.target.value || null })}>
          <option value="">Не назначено</option>
          {team.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.full_name}
            </option>
          ))}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={`${id}-due`}>Срок</Label>
        <Input id={`${id}-due`} type="date" min={initial ? undefined : today} value={v.due_on ?? ""} onChange={(e) => setV({ ...v, due_on: e.target.value || null })} />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={`${id}-prio`}>Важность</Label>
        <Select id={`${id}-prio`} value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value as TaskPriority })}>
          {(Object.keys(PRIORITY) as TaskPriority[]).map((p) => (
            <option key={p} value={p}>
              {PRIORITY[p].label}
            </option>
          ))}
        </Select>
      </div>
      <div className="sm:col-span-6">
        <Button type="submit" disabled={busy || !v.title.trim()}>
          {busy ? "Сохраняю…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

function TaskCard({
  t,
  today,
  nameOf,
  open,
  onToggle,
  onDragStart,
  onDragEnd,
  onMove,
  team,
  canDelete,
  onSave,
  onDelete,
}: {
  t: StaffTask;
  today: string;
  nameOf: (id: string | null) => string;
  open: boolean;
  onToggle: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (s: TaskStatus) => void;
  team: TeamMember[];
  canDelete: boolean;
  onSave: (v: FormValue) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const color = PRIORITY[t.priority].color;
  const overdue = t.status !== "done" && t.due_on && t.due_on < today;
  const idx = TASK_COLUMNS.findIndex((c) => c.id === t.status);
  const author = nameOf(t.created_by) || "—";
  const doer = nameOf(t.assignee);
  return (
    <article
      draggable={!open}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-label={`Задача: ${t.title}`}
      className={`rounded-2xl border border-navy/10 bg-[var(--card)] text-sm shadow-sm ${t.status === "done" ? "opacity-70" : ""}`}
      style={{ borderLeft: `4px solid ${color}` }}
    >
      <button type="button" onClick={onToggle} aria-expanded={open} className="block w-full px-3 py-2.5 text-left">
        <span className={`block font-medium leading-snug text-navy ${t.status === "done" ? "line-through decoration-navy/30" : ""}`}>{t.title}</span>
        {t.description && !open ? <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{t.description}</span> : null}
        <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          {t.status !== "done" ? (
            <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: `${color}1a`, color }}>
              {PRIORITY[t.priority].label}
            </span>
          ) : null}
          {t.due_on && t.status !== "done" ? (
            <span className={`rounded-full px-2 py-0.5 ${overdue ? "bg-burgundy/10 font-semibold text-burgundy" : "bg-navy/[0.05] text-muted"}`}>
              {overdue ? "просрочено · " : "до "}
              {fmtShort(t.due_on)}
            </span>
          ) : null}
          {t.status === "done" && t.done_at ? <span className="text-muted">готово {fmtShort(t.done_at)}</span> : null}
        </span>
        <span className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
          <Avatar name={author} title={`Задал: ${author}`} />
          <span aria-hidden="true">→</span>
          {doer ? <Avatar name={doer} title={`Делает: ${doer}`} /> : <span className="italic">не назначено</span>}
          <span className="ml-1 truncate">
            {author.split(" ")[0]} → {doer ? doer.split(" ")[0] : "—"} · {fmtShort(t.created_at)}
          </span>
        </span>
      </button>
      <div className="flex items-center justify-between gap-2 border-t border-navy/[0.06] px-2 py-1">
        <button type="button" disabled={idx === 0} onClick={() => onMove(TASK_COLUMNS[idx - 1].id)} className="rounded-full px-2 py-0.5 text-xs text-muted hover:text-navy disabled:invisible" aria-label={`В «${TASK_COLUMNS[Math.max(0, idx - 1)].label}»`}>
          ← {idx > 0 ? TASK_COLUMNS[idx - 1].label : ""}
        </button>
        <button
          type="button"
          disabled={idx === TASK_COLUMNS.length - 1}
          onClick={() => onMove(TASK_COLUMNS[idx + 1].id)}
          className="rounded-full px-2 py-0.5 text-xs font-semibold text-gold hover:underline disabled:invisible"
          aria-label={`В «${TASK_COLUMNS[Math.min(TASK_COLUMNS.length - 1, idx + 1)].label}»`}
        >
          {idx < TASK_COLUMNS.length - 1 ? TASK_COLUMNS[idx + 1].label : ""} →
        </button>
      </div>
      {open ? (
        <div className="space-y-2 border-t border-navy/[0.06] px-3 py-3">
          <p className="text-xs text-muted">
            Задал(а) {author}, {new Date(t.created_at).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
          </p>
          <TaskForm
            team={team}
            today={today}
            submitLabel="Сохранить"
            initial={{ title: t.title, description: t.description, priority: t.priority, assignee: t.assignee, due_on: t.due_on }}
            onSubmit={onSave}
          />
          {canDelete ? (
            <button type="button" onClick={() => void onDelete()} className="text-xs text-burgundy hover:underline">
              удалить задачу
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function Avatar({ name, title }: { name: string; title: string }) {
  return (
    <span title={title} aria-label={title} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gold/15 text-[10px] font-semibold text-gold">
      {initials(name)}
    </span>
  );
}
