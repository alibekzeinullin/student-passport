"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { useAuth } from "@/context/AuthContext";
import { isHead } from "@/lib/staff";
import { useDraft } from "@/lib/draft";
import { NewTaskPhotos, TaskPhotos } from "@/components/tasks/TaskPhotos";
import { usePathname } from "next/navigation";
import { inSatSection } from "@/lib/admin-section";
import { useLive } from "@/lib/live";
import { isoDate } from "@/lib/lessons";
import {
  compareTasks,
  createBoard,
  createTask,
  deleteBoard,
  deleteTask,
  loadBoards,
  loadTasks,
  loadTeam,
  PRIORITY,
  renameBoard,
  TASK_COLUMNS,
  updateTask,
  type StaffTask,
  type TaskBoard,
  type TaskPriority,
  type TaskSection,
  type TaskStatus,
  type TeamMember,
} from "@/lib/tasks";

/** «Я задал»: чьи задачи показать — все, без исполнителя или человек */
const ANYONE = "";
const NOBODY = "none";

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
  // доски менторства и SAT отдельно; команда SAT видит только свои (база другие и не отдаст)
  const pathSat = inSatSection(usePathname());
  const both = user?.role === "admin";
  const section: TaskSection = pathSat || !both ? "sat" : "mentoring";
  const [allTasks, setTasks] = useState<StaffTask[] | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [allBoards, setBoards] = useState<TaskBoard[]>([]);
  const boards = useMemo(() => allBoards.filter((b) => b.section === section), [allBoards, section]);
  const tasks = useMemo(() => (allTasks ? allTasks.filter((t) => boards.some((b) => b.id === t.board_id)) : null), [allTasks, boards]);
  const [boardId, setBoardId] = useDraft<string>("tasks:board", "mine"); // "mine" — мои задачи, "set" — я задал другим, "all" — все, иначе id доски
  const [boardForm, setBoardForm] = useState<"new" | "rename" | null>(null);
  const [person, setPerson] = useDraft<string>("tasks:person", ANYONE);
  const [adding, setAdding] = useDraft("tasks:adding", false);
  const [openId, setOpenId] = useDraft<string | null>("tasks:open", null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const today = isoDate(new Date());

  const reload = useCallback(async () => {
    try {
      const [t, m, b] = await Promise.all([loadTasks(), loadTeam(), loadBoards()]);
      setTasks(t);
      setTeam(m);
      setBoards(b);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);
  useLive(["staff_tasks", "task_boards"], () => void reload());

  // кто, кроме автора и исполнителя, видит задачи SAT — говорим прямо
  const overseers = section === "sat" ? team.filter((m) => m.sees_all_tasks) : [];
  const seesAll = overseers.some((m) => m.user_id === user?.id);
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

  const board = boards.find((b) => b.id === boardId) ?? null;
  const onlyMine = boardId === "mine";
  const onlySet = boardId === "set";
  const setByMe = useCallback((t: StaffTask) => t.created_by === user?.id && t.assignee !== user?.id, [user?.id]);
  const onBoard = useMemo(
    () => (tasks ?? []).filter((t) => (onlyMine ? t.assignee === user?.id : onlySet ? setByMe(t) : !board || t.board_id === board.id)),
    [tasks, board, onlyMine, onlySet, setByMe, user?.id],
  );
  const shown = useMemo(() => {
    if (!onlySet || person === ANYONE) return onBoard;
    const list = onBoard.filter((t) => (t.assignee ?? NOBODY) === person);
    return list.length ? list : onBoard; // у человека задач больше нет — показываем все
  }, [onBoard, onlySet, person]);
  // «Я задал»: по каждому человеку — сколько осталось, просрочено и сделано
  const people = useMemo(() => {
    if (!onlySet) return [];
    const by = new Map<string, { id: string; open: number; late: number; done: number }>();
    onBoard.forEach((t) => {
      const id = t.assignee ?? NOBODY;
      const p = by.get(id) ?? { id, open: 0, late: 0, done: 0 };
      if (t.status === "done") p.done++;
      else p.open++;
      if (t.status !== "done" && t.due_on && t.due_on < today) p.late++;
      by.set(id, p);
    });
    return [...by.values()].sort((a, b) => b.late - a.late || b.open - a.open);
  }, [onlySet, onBoard, today]);
  const column = (s: TaskStatus) => shown.filter((t) => t.status === s).sort(compareTasks(user?.id));
  const canEdit = (t: StaffTask) => t.created_by === user?.id || (!t.assignee && isHead(user));
  const canMove = (t: StaffTask) => canEdit(t) || t.assignee === user?.id;
  const move = (t: StaffTask, status: TaskStatus) => {
    if (t.status === status || !canMove(t)) return;
    // сразу двигаем на экране, база догонит
    setTasks((prev) => (prev ? prev.map((x) => (x.id === t.id ? { ...x, status } : x)) : prev));
    void run(() => updateTask(t.id, { status }));
  };

  return (
    <RequireAuth role={["admin", "staff"]}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">{section === "sat" ? "SAT" : "Менторство"}</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">{section === "sat" ? "Задачи SAT" : "Задачи менторства"}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">{seesAll ? "Вам видны все задачи SAT — вкладка «Все задачи». Остальные видят только свои: те, что задали сами или получили." : `Вы видите только свои задачи: те, что задали сами или получили.${overseers.length ? ` Все задачи видят ${overseers.map((m) => m.full_name).join(" и ")}.` : ""}`} Задачу без исполнителя видит вся команда. Кто что сделал из того, что задали вы, — во вкладке «Я задал». Менять и удалять может тот, кто задал; исполнитель двигает её по колонкам.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Доски">
          {[{ id: "mine", name: "Мои задачи" }, { id: "set", name: "Я задал" }, { id: "all", name: "Все задачи" }, ...boards].map((b) => {
            const on = (board?.id ?? (onlyMine ? "mine" : onlySet ? "set" : "all")) === b.id;
            const n = (tasks ?? []).filter((t) => t.status !== "done" && (b.id === "all" || (b.id === "mine" ? t.assignee === user?.id : b.id === "set" ? setByMe(t) : t.board_id === b.id))).length;
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setBoardId(b.id);
                  setBoardForm(null);
                }}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${on ? "border-gold bg-gold text-gold-ink" : "border-navy/15 bg-[var(--card)] text-navy hover:border-navy/40"}`}
              >
                {b.name}
                {tasks ? <span className="ml-1.5 text-xs opacity-70">{n}</span> : null}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setBoardForm(boardForm === "new" ? null : "new")}
            className="rounded-xl border border-dashed border-navy/30 px-4 py-2 text-sm text-navy hover:border-navy"
          >
            + Новая доска
          </button>
          {board && (board.created_by === user?.id || isHead(user)) ? (
            <span className="flex gap-3 pl-1 text-xs text-muted">
              <button type="button" className="hover:text-navy hover:underline" onClick={() => setBoardForm(boardForm === "rename" ? null : "rename")}>
                Переименовать доску
              </button>
              {tasks && !tasks.some((t) => t.board_id === board.id) ? (
                <button
                  type="button"
                  className="text-burgundy hover:underline"
                  onClick={async () => {
                    if (!window.confirm(`Удалить доску «${board.name}»?`)) return;
                    if (await run(() => deleteBoard(board.id), "Доска удалена")) setBoardId("all");
                  }}
                >
                  Удалить доску
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
        {boardForm ? (
          <BoardForm
            key={`${boardForm}-${board?.id ?? ""}`}
            initial={boardForm === "rename" ? (board?.name ?? "") : ""}
            submitLabel={boardForm === "rename" ? "Сохранить название" : "Создать доску"}
            onSubmit={async (name) => {
              const done =
                boardForm === "rename" && board
                  ? await run(() => renameBoard(board.id, name), "Доска переименована")
                  : await run(async () => setBoardId(await createBoard(name, section)), `Доска «${name}» создана`);
              if (done) setBoardForm(null);
            }}
          />
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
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
            draftKey={`task:new:${section}`}
            team={team}
            boards={boards}
            defaultBoard={board?.id ?? boards[0]?.id ?? ""}
            today={today}
            submitLabel="Создать задачу"
            onSubmit={async (v, photos) => {
              let created = true;
              const ok = await run(async () => {
                try {
                  await createTask(v, photos);
                } catch (e) {
                  // задача уже есть, не загрузились только фото — форму закрываем, чтобы не создать вторую
                  created = (e as Error).message.startsWith("Задача создана");
                  throw e;
                }
              }, "Задача создана");
              if (ok || created) {
                setAdding(false);
                // поставил задачу другому — показываем её, в «Мои задачи» она не попадёт
                if (onlyMine && v.assignee !== user?.id) {
                  setBoardId("set");
                  setPerson(ANYONE);
                }
              }
              if (!ok) await reload();
              return ok || created;
            }}
          />
        ) : null}

        {tasks && onlySet && people.length ? (
          <div role="group" aria-label="Кому задал" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {people.map((p) => {
              const on = person === p.id;
              const total = p.open + p.done;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPerson(on ? ANYONE : p.id)}
                  title={on ? "Показать всех" : "Показать только эти задачи"}
                  className={`rounded-2xl border bg-[var(--card)] px-4 py-3 text-left transition ${on ? "border-gold ring-2 ring-gold/40" : "border-navy/10 hover:border-gold"}`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold text-navy">{p.id === NOBODY ? "Не назначено" : nameOf(p.id)}</span>
                    <span className="shrink-0 text-xs text-muted">
                      сделано {p.done} из {total}
                    </span>
                  </span>
                  <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-navy/10">
                    <span className="block h-full rounded-full" style={{ width: `${Math.round((100 * p.done) / total)}%`, background: "#2f855a" }} />
                  </span>
                  <span className="mt-1.5 block text-xs text-muted">
                    {p.open ? `осталось ${p.open}` : "всё сделано"}
                    {p.late ? <span className="font-semibold text-burgundy"> · просрочено {p.late}</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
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
                        boards={both ? allBoards : boards}
                        boardName={board ? "" : (boards.find((b) => b.id === t.board_id)?.name ?? "")}
                        userId={user?.id}
                        onChanged={reload}
                        mine={t.assignee === user?.id}
                        canEdit={canEdit(t)}
                        canMove={canMove(t)}
                        onSave={async (v) => {
                          const ok = await run(() => updateTask(t.id, v), "Задача сохранена");
                          if (ok) setOpenId(null);
                          return ok;
                        }}
                        onDelete={async () => {
                          if (!window.confirm(`Удалить задачу «${t.title}»?`)) return;
                          await run(() => deleteTask(t.id, t.staff_task_files), "Задача удалена");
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

type FormValue = { board_id: string; title: string; description: string; priority: TaskPriority; assignee: string | null; due_on: string | null };

function TaskForm({ team, boards, defaultBoard = "", today, initial, draftKey, submitLabel, onSubmit }: { team: TeamMember[]; boards: TaskBoard[]; defaultBoard?: string; today: string; initial?: FormValue; draftKey: string; submitLabel: string; onSubmit: (v: FormValue, photos: File[]) => Promise<boolean> }) {
  // недописанная задача не пропадает, если уйти на другую страницу
  const [v, setV, forget] = useDraft<FormValue>(draftKey, initial ?? { board_id: defaultBoard, title: "", description: "", priority: "normal", assignee: null, due_on: null });
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const id = initial ? "edit" : "new";
  // исполнитель — из команды того раздела, чья доска
  const section = boards.find((b) => b.id === v.board_id)?.section;
  const people = team.filter((m) => !section || m.sections.includes(section) || m.user_id === v.assignee);
  return (
    <form
      className="sp-glass grid gap-3 rounded-3xl border px-5 py-4 sm:grid-cols-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!v.title.trim()) return;
        setBusy(true);
        if (await onSubmit(v, photos)) forget();
        setBusy(false);
      }}
    >
      <div className="sm:col-span-6">
        <Label htmlFor={`${id}-title`}>Что сделать</Label>
        <Input id={`${id}-title`} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Например: добавить вкладку Partial для Fusion" required />
      </div>
      <div className="sm:col-span-6">
        <Label htmlFor={`${id}-desc`}>Подробности</Label>
        <Textarea id={`${id}-desc`} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} className="min-h-20" placeholder="Где, что именно, ссылка…" />
        {!initial ? (
          <div className="mt-2">
            <NewTaskPhotos files={photos} onChange={setPhotos} />
          </div>
        ) : null}
      </div>
      <div className="sm:col-span-3 xl:col-span-2">
        <Label htmlFor={`${id}-board`}>Доска</Label>
        <Select id={`${id}-board`} value={v.board_id} onChange={(e) => setV({ ...v, board_id: e.target.value })}>
          {new Set(boards.map((b) => b.section)).size > 1
            ? (["mentoring", "sat"] as const).map((sec) => (
                <optgroup key={sec} label={sec === "sat" ? "SAT" : "Менторство"}>
                  {boards
                    .filter((b) => b.section === sec)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </optgroup>
              ))
            : boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
        </Select>
      </div>
      <div className="sm:col-span-3 xl:col-span-2">
        <Label htmlFor={`${id}-who`}>Кто делает</Label>
        <Select id={`${id}-who`} value={v.assignee ?? ""} onChange={(e) => setV({ ...v, assignee: e.target.value || null })}>
          <option value="">Не назначено — увидит вся команда</option>
          {people.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.full_name}
            </option>
          ))}
        </Select>
        <p className="mt-1 text-xs text-muted">{v.assignee ? `Увидите вы и исполнитель${section === "sat" && team.some((m) => m.sees_all_tasks) ? `, а также ${team.filter((m) => m.sees_all_tasks).map((m) => m.full_name).join(" и ")}` : ""}.` : "Без исполнителя задачу увидят все."}</p>
      </div>
      <div className="sm:col-span-3 xl:col-span-1">
        <Label htmlFor={`${id}-due`}>Срок</Label>
        <Input id={`${id}-due`} type="date" min={initial ? undefined : today} value={v.due_on ?? ""} onChange={(e) => setV({ ...v, due_on: e.target.value || null })} />
      </div>
      <div className="sm:col-span-3 xl:col-span-1">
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

function BoardForm({ initial, submitLabel, onSubmit }: { initial: string; submitLabel: string; onSubmit: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        await onSubmit(name.trim());
        setBusy(false);
      }}
    >
      <div className="w-72">
        <Input aria-label="Название доски" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Например: Набор 4 потока" autoFocus />
      </div>
      <Button type="submit" disabled={busy || !name.trim()}>
        {submitLabel}
      </Button>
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
  boards,
  boardName,
  userId,
  onChanged,
  mine,
  canEdit,
  canMove,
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
  boards: TaskBoard[];
  boardName: string;
  userId?: string;
  onChanged: () => Promise<void>;
  mine: boolean;
  canEdit: boolean;
  canMove: boolean;
  onSave: (v: FormValue) => Promise<boolean>;
  onDelete: () => Promise<void>;
}) {
  const color = PRIORITY[t.priority].color;
  // над текстом мышь выделяет, за остальную карточку её перетаскивают
  const [overText, setOverText] = useState(false);
  const [copied, setCopied] = useState(false);
  const textArea = { onPointerEnter: () => setOverText(true), onPointerLeave: () => setOverText(false) };
  const toggle = () => {
    if (!window.getSelection()?.toString()) onToggle(); // выделяли текст — не сворачиваем
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText([t.title, t.description].filter(Boolean).join("\n\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Скопируйте текст:", [t.title, t.description].filter(Boolean).join(" — "));
    }
  };
  const overdue = t.status !== "done" && t.due_on && t.due_on < today;
  const idx = TASK_COLUMNS.findIndex((c) => c.id === t.status);
  const author = nameOf(t.created_by) || "—";
  const doer = nameOf(t.assignee);
  return (
    <article
      draggable={!open && canMove && !overText}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-label={`Задача: ${t.title}`}
      className={`rounded-2xl border border-navy/10 bg-[var(--card)] text-sm shadow-sm ${t.status === "done" ? "opacity-70" : ""} ${mine && t.status !== "done" ? "ring-1 ring-gold/50" : ""}`}
      style={{ borderLeft: `4px solid ${color}` }}
    >
      {/* не <button>: текст внутри кнопки браузер не даёт выделить */}
      <div
        role="button"
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onToggle();
        }}
        aria-expanded={open}
        className="block w-full cursor-pointer px-3 py-2.5 text-left"
      >
        <span {...textArea} className={`block w-fit max-w-full cursor-text select-text break-words font-medium leading-snug text-navy ${t.status === "done" ? "line-through decoration-navy/30" : ""}`}>{t.title}</span>
        {t.description && !open ? <span {...textArea} className="mt-0.5 line-clamp-2 cursor-text select-text break-words text-xs text-muted">{t.description}</span> : null}
        <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          {mine && t.status !== "done" ? <span className="rounded-full bg-gold px-2 py-0.5 font-semibold text-gold-ink">моя</span> : null}
          {boardName ? <span className="rounded-full border border-navy/15 px-2 py-0.5 text-navy">{boardName}</span> : null}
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
          {t.staff_task_files?.length ? <span className="rounded-full bg-navy/[0.05] px-2 py-0.5 text-muted">фото: {t.staff_task_files.length}</span> : null}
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
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-navy/[0.06] px-2 py-1">
        <button type="button" disabled={idx === 0 || !canMove} onClick={() => onMove(TASK_COLUMNS[idx - 1].id)} className="rounded-full px-2 py-0.5 text-xs text-muted hover:text-navy disabled:invisible" aria-label={`В «${TASK_COLUMNS[Math.max(0, idx - 1)].label}»`}>
          ← {idx > 0 ? TASK_COLUMNS[idx - 1].label : ""}
        </button>
        <button type="button" onClick={() => void copy()} title="Название и подробности" className="min-h-8 rounded-full px-2 py-0.5 text-xs text-muted hover:text-navy hover:underline">
          {copied ? "Скопировано" : "Копировать"}
        </button>
        <button
          type="button"
          disabled={idx === TASK_COLUMNS.length - 1 || !canMove}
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
          <TaskPhotos taskId={t.id} files={t.staff_task_files ?? []} userId={userId} isAuthor={t.created_by === userId} onChanged={onChanged} />
          {canEdit ? (
          <TaskForm
            team={team}
            boards={boards}
            today={today}
            submitLabel="Сохранить"
            draftKey={`task:${t.id}`}
            initial={{ board_id: t.board_id, title: t.title, description: t.description, priority: t.priority, assignee: t.assignee, due_on: t.due_on }}
            onSubmit={onSave}
          />
          ) : (
            <>
              {t.description ? <p className="whitespace-pre-wrap text-sm text-navy">{t.description}</p> : null}
              <p className="text-xs text-muted">Изменить или удалить может {author}.</p>
            </>
          )}
          {canEdit ? (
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
