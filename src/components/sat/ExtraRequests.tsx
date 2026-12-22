"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { useAuth } from "@/context/AuthContext";
import { useLive } from "@/lib/live";
import { loadGroupRoster } from "@/lib/lessons";
import {
  astanaIso,
  astanaParts,
  createExtraRequest,
  deleteExtra,
  loadExtraRequests,
  scheduleExtra,
  setExtraDone,
  type ExtraRequest,
} from "@/lib/extra";

type Run = (fn: () => Promise<void>, done?: string) => Promise<boolean>;

/**
 * Доп. занятия: учитель выбирает учеников и пишет проблемную тему → задача куратору.
 * Куратор (и руководитель) назначает время, проводит и отмечает «проведено». Учителя видят статус своих заявок.
 */
export function ExtraRequests({
  groups,
  canRun,
  today,
  run,
}: {
  /** группы, для которых пользователь может оставить заявку */
  groups: { id: string; name: string }[];
  /** куратор / руководитель — проводит доп. занятия */
  canRun: boolean;
  today: string;
  run: Run;
}) {
  const { user } = useAuth();
  const me = user?.id ?? "";
  const [rows, setRows] = useState<ExtraRequest[] | null>(null);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await loadExtraRequests());
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useLive(["sat_extra_requests"], () => void load());

  const act: Run = async (fn, done) => {
    const ok = await run(fn, done);
    await load();
    return ok;
  };

  // Куратор видит все заявки; учитель — свои
  const visible = (rows ?? []).filter((r) => canRun || r.created_by === me);
  const open = visible.filter((r) => r.status !== "done");
  const done = visible.filter((r) => r.status === "done");
  if (!rows && !error) return null;
  if (!groups.length && !canRun && !visible.length) return null;

  return (
    <section className="sp-glass rounded-3xl border px-5 py-5 sm:px-6" aria-label="Доп. занятия">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg text-navy">
            Доп. занятия{open.length ? <span className="text-gold"> · {open.length}</span> : null}
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {canRun
              ? "Заявки учителей: кого подтянуть и по какой теме. Назначьте время, проведите и отметьте «Проведено» — учитель увидит."
              : "Выберите учеников и напишите проблемную тему — заявка уйдёт куратору. Куратор назначит время и проведёт занятие, здесь появится отметка."}
          </p>
        </div>
        {groups.length ? (
          <Button type="button" variant={formOpen ? "secondary" : "primary"} onClick={() => setFormOpen((v) => !v)}>
            {formOpen ? "Отмена" : "+ Заявка на доп. занятие"}
          </Button>
        ) : null}
      </div>

      {error ? <p className="mt-3 text-sm text-burgundy">{error}</p> : null}

      {formOpen ? (
        <RequestForm
          groups={groups}
          onSubmit={async (input) => {
            if (await act(() => createExtraRequest(input), `Заявка отправлена куратору: ${input.studentIds.length} уч.`)) setFormOpen(false);
          }}
        />
      ) : null}

      {open.length ? (
        <ul className="mt-4 space-y-2">
          {open.map((r) => (
            <RequestRow key={r.id} r={r} canRun={canRun} mine={r.created_by === me} today={today} run={act} />
          ))}
        </ul>
      ) : rows ? (
        <p className="mt-4 text-sm text-muted">{canRun ? "Новых заявок нет." : "Открытых заявок нет."}</p>
      ) : null}

      {done.length ? (
        <div className="mt-4 border-t border-white/[0.07] pt-3">
          <button type="button" onClick={() => setShowDone((v) => !v)} className="text-sm text-muted hover:text-navy" aria-expanded={showDone}>
            {showDone ? "Скрыть проведённые" : `Проведённые · ${done.length}`}
          </button>
          {showDone ? (
            <ul className="mt-2 space-y-2">
              {done.map((r) => (
                <RequestRow key={r.id} r={r} canRun={canRun} mine={r.created_by === me} today={today} run={act} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function RequestRow({ r, canRun, mine, today, run }: { r: ExtraRequest; canRun: boolean; mine: boolean; today: string; run: Run }) {
  const at = r.scheduled_at ? astanaParts(r.scheduled_at) : null;
  const [date, setDate] = useState(at?.date ?? today);
  const [time, setTime] = useState(at?.time ?? "17:00");
  const [editing, setEditing] = useState(false);
  const isDone = r.status === "done";
  const who = r.student_names.join(", ");

  return (
    <li className={`rounded-2xl border px-4 py-3 ${isDone ? "border-emerald-500/30 bg-emerald-500/[0.04]" : r.status === "scheduled" ? "border-gold/40 bg-gold/[0.05]" : "border-white/10"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-navy">
            <span className="font-semibold">{who}</span>
            <span className="text-muted"> · {r.group_name}</span>
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-navy">{r.comment}</p>
          <p className="mt-1 text-xs text-muted">
            от {r.created_by_name || "учителя"} · {astanaParts(r.created_at).label}
          </p>
        </div>
        <span
          className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${
            isDone ? "bg-emerald-500/15 text-emerald-300" : r.status === "scheduled" ? "bg-gold/15 text-gold" : "bg-white/[0.06] text-muted"
          }`}
        >
          {isDone
            ? `✓ проведено${r.done_at ? ` ${astanaParts(r.done_at).label.split(",")[0]}` : ""}`
            : at
              ? `назначено: ${at.label}`
              : "ждёт куратора"}
        </span>
      </div>

      {isDone && r.done_by_name ? <p className="mt-1 text-xs text-muted">провёл(а): {r.done_by_name}</p> : null}

      {canRun ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {!isDone && (editing || !at) ? (
            <>
              <div>
                <Label htmlFor={`x-date-${r.id}`}>Дата</Label>
                <Input id={`x-date-${r.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
              </div>
              <div>
                <Label htmlFor={`x-time-${r.id}`}>Время</Label>
                <Input id={`x-time-${r.id}`} type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-28" />
              </div>
              <Button
                type="button"
                disabled={!date || !time}
                onClick={async () => {
                  if (await run(() => scheduleExtra(r.id, astanaIso(date, time)), `Доп. занятие назначено: ${who}`)) setEditing(false);
                }}
              >
                Назначить
              </Button>
            </>
          ) : null}
          {!isDone && at && !editing ? (
            <SmallBtn onClick={() => setEditing(true)}>Изменить время</SmallBtn>
          ) : null}
          {!isDone ? (
            <SmallBtn strong onClick={() => void run(() => setExtraDone(r.id, true, r.scheduled_at), `Отмечено: доп. занятие проведено (${who})`)}>
              ✓ Проведено
            </SmallBtn>
          ) : (
            <SmallBtn onClick={() => void run(() => setExtraDone(r.id, false, r.scheduled_at), "Отметка «проведено» снята")}>Отменить «проведено»</SmallBtn>
          )}
          <SmallBtn
            danger
            onClick={() => {
              if (window.confirm("Удалить заявку?")) void run(() => deleteExtra(r.id), "Заявка удалена");
            }}
          >
            Удалить
          </SmallBtn>
        </div>
      ) : mine && !isDone ? (
        <div className="mt-2">
          <SmallBtn
            danger
            onClick={() => {
              if (window.confirm("Отозвать заявку?")) void run(() => deleteExtra(r.id), "Заявка отозвана");
            }}
          >
            Отозвать
          </SmallBtn>
        </div>
      ) : null}
    </li>
  );
}

function SmallBtn({ children, onClick, danger = false, strong = false }: { children: string; onClick: () => void; danger?: boolean; strong?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs transition ${
        danger
          ? "border-burgundy/40 text-burgundy hover:bg-burgundy/10"
          : strong
            ? "border-emerald-500/50 bg-emerald-500/10 font-semibold text-emerald-300 hover:bg-emerald-500/20"
            : "border-white/15 text-navy hover:border-gold/60"
      }`}
    >
      {children}
    </button>
  );
}

function RequestForm({
  groups,
  onSubmit,
}: {
  groups: { id: string; name: string }[];
  onSubmit: (input: { groupId: string; studentIds: string[]; comment: string }) => Promise<void>;
}) {
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const [members, setMembers] = useState<{ student_id: string; full_name: string }[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    void loadGroupRoster(groupId).then((r) => {
      if (cancelled) return;
      setMembers(r);
      setPicked(new Set());
    });
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  const all = members ?? [];
  const allPicked = all.length > 0 && all.every((m) => picked.has(m.student_id));

  return (
    <div className="mt-4 grid gap-4 rounded-2xl border border-gold/25 px-4 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="xr-group">Группа</Label>
          <Select id="xr-group" value={groupId} onChange={(e) => setGroupId(e.target.value)} className="!w-56">
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        {all.length ? (
          <button
            type="button"
            onClick={() => setPicked(allPicked ? new Set() : new Set(all.map((m) => m.student_id)))}
            className="mb-1 rounded-full border border-white/15 px-3 py-1.5 text-xs text-navy hover:border-gold/60"
          >
            {allPicked ? "Убрать всех" : "Выбрать всю группу"}
          </button>
        ) : null}
      </div>
      <div>
        <Label>Ученики</Label>
        {members === null ? (
          <p className="text-sm text-muted">Загрузка…</p>
        ) : !all.length ? (
          <p className="text-sm text-muted">В группе пока нет учеников.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {all.map((m) => (
              <label
                key={m.student_id}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${picked.has(m.student_id) ? "border-gold bg-gold/10 text-navy" : "border-white/15 text-navy"}`}
              >
                <input
                  type="checkbox"
                  checked={picked.has(m.student_id)}
                  onChange={(e) => {
                    const n = new Set(picked);
                    if (e.target.checked) n.add(m.student_id);
                    else n.delete(m.student_id);
                    setPicked(n);
                  }}
                />
                {m.full_name}
              </label>
            ))}
          </div>
        )}
      </div>
      <div>
        <Label htmlFor="xr-comment">Проблемная тема — что разобрать</Label>
        <Textarea
          id="xr-comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Например: путается в Boundaries (запятые и точки с запятой), 3 практиса подряд ниже 50%"
          className="min-h-20"
        />
      </div>
      <div>
        <Button
          type="button"
          disabled={busy || !groupId || !picked.size || !comment.trim()}
          onClick={async () => {
            setBusy(true);
            await onSubmit({ groupId, studentIds: all.filter((m) => picked.has(m.student_id)).map((m) => m.student_id), comment });
            setBusy(false);
          }}
        >
          {busy ? "Отправляю…" : "Отправить куратору"}
        </Button>
      </div>
    </div>
  );
}
