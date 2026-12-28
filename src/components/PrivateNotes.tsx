"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useStudents } from "@/context/StudentsContext";
import { todayLocal } from "@/lib/api-client";
import { createNote, deleteNote, loadNotes, NOTE_KINDS, updateNote, type NoteInput, type NoteKind, type PrivateNote } from "@/lib/private-notes";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { appendText, VoiceButton } from "@/components/ui/VoiceButton";

const PLACEHOLDER: Record<NoteKind, string> = {
  parents: "О чём говорили, что важно родителям, о чём договорились",
  request: "О чём попросили и к какому сроку",
  remark: "Что вы заметили",
  advice: "Что посоветовали или хотите посоветовать",
};

function dateRu(d: string): string {
  return new Date(`${d}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

/** Личные заметки: у ученика (studentId) или все сразу. Другим сайт их не показывает — так устроено в базе. */
export function PrivateNotes({ studentId }: { studentId?: string }) {
  const { students, getStudent } = useStudents();
  const [notes, setNotes] = useState<PrivateNote[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [filter, setFilter] = useState<NoteKind | "open" | "">("");
  const [who, setWho] = useState("");

  const reload = async () => setNotes(await loadNotes(studentId));
  useEffect(() => {
    let cancelled = false;
    loadNotes(studentId).then(
      (n) => !cancelled && setNotes(n),
      (e) => {
        console.error(e);
        if (!cancelled) setError("Не удалось загрузить заметки. Обновите страницу.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const run = async (fn: () => Promise<void>) => {
    setError("");
    try {
      await fn();
      await reload();
      return true;
    } catch (e) {
      console.error(e);
      setError("Не сохранилось. Попробуйте ещё раз.");
      return false;
    }
  };

  const nameOf = (id: string | null) => {
    if (!id) return "Без ученика";
    const s = getStudent(id);
    return s ? `${s.lastName} ${s.firstName}`.trim() : "Бывший ученик";
  };
  const options = students.map((s) => ({ id: s.id, name: `${s.lastName} ${s.firstName}`.trim() })).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const openRequests = (notes ?? []).filter((n) => n.kind === "request" && !n.done).length;
  const shown = (notes ?? []).filter((n) => (filter === "open" ? n.kind === "request" && !n.done : !filter || n.kind === filter) && (!who || n.student_id === who));

  return (
    <section aria-label="Мои заметки" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          <span className="text-gold">Видите только вы.</span> Ученик, родители и другие сотрудники на сайте эти заметки не увидят.
        </p>
        <Button type="button" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          {adding ? "Отмена" : "+ Заметка"}
        </Button>
      </div>

      {adding ? (
        <NoteForm
          initial={{ student_id: studentId ?? (who || null), kind: "parents", note_date: todayLocal(), body: "" }}
          students={studentId ? undefined : options}
          onSave={async (n) => {
            if (await run(() => createNote(n))) {
              setAdding(false);
              setFilter("");
            }
          }}
        />
      ) : null}

      {error ? (
        <p role="alert" className="rounded-2xl border border-burgundy/30 bg-burgundy/10 px-4 py-2.5 text-sm text-burgundy">
          {error}
        </p>
      ) : null}

      {notes?.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Показать" className="flex flex-wrap gap-2">
            {[{ id: "" as const, label: "Все" }, ...NOTE_KINDS, ...(openRequests ? [{ id: "open" as const, label: `Не выполнено: ${openRequests}` }] : [])].map((k) => (
              <button
                key={k.id || "all"}
                type="button"
                aria-pressed={filter === k.id}
                onClick={() => setFilter(k.id)}
                className={`min-h-9 rounded-full border px-3.5 text-sm transition ${filter === k.id ? "border-gold bg-gold font-semibold text-gold-ink" : "border-white/15 text-navy hover:border-gold/60"}`}
              >
                {k.label}
              </button>
            ))}
          </div>
          {studentId ? null : (
            <Select aria-label="Ученик" value={who} onChange={(e) => setWho(e.target.value)} className="!w-auto max-w-full">
              <option value="">Все ученики</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      ) : null}

      {notes === null ? (
        error ? null : <p className="text-sm text-muted">Загрузка…</p>
      ) : !shown.length ? (
        <p className="rounded-3xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-muted">
          {notes.length ? "Таких заметок нет." : "Пока пусто. Сюда удобно записывать встречи с родителями, их просьбы и свои наблюдения."}
        </p>
      ) : (
        <ul className="space-y-3">
          {shown.map((n) =>
            editing === n.id ? (
              <li key={n.id}>
                <NoteForm
                  initial={n}
                  students={studentId ? undefined : options}
                  onCancel={() => setEditing(null)}
                  onSave={async (v) => {
                    if (await run(() => updateNote(n.id, v))) setEditing(null);
                  }}
                />
              </li>
            ) : (
              <li key={n.id} className="sp-glass rounded-3xl border px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="text-sm">
                    <span className="font-semibold text-gold">{NOTE_KINDS.find((k) => k.id === n.kind)?.label}</span>
                    <span className="text-muted"> · {dateRu(n.note_date)}</span>
                    {studentId ? null : n.student_id && getStudent(n.student_id) ? (
                      <>
                        <span className="text-muted"> · </span>
                        <Link href={`/admin/students/${n.student_id}?tab=notes`} className="text-navy hover:underline">
                          {nameOf(n.student_id)}
                        </Link>
                      </>
                    ) : (
                      <span className="text-muted"> · {nameOf(n.student_id)}</span>
                    )}
                  </p>
                  <span className="flex gap-4 text-sm">
                    <button type="button" onClick={() => setEditing(n.id)} className="text-muted hover:text-navy">
                      Изменить
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("Удалить заметку? Вернуть её не получится.")) void run(() => deleteNote(n.id));
                      }}
                      className="text-muted hover:text-burgundy"
                    >
                      Удалить
                    </button>
                  </span>
                </div>
                <p className={`mt-2 whitespace-pre-wrap break-words text-[15px] leading-relaxed ${n.done ? "text-muted" : "text-navy"}`}>{n.body}</p>
                {n.kind === "request" ? (
                  <label className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-2.5 text-sm text-navy">
                    <input type="checkbox" checked={n.done} onChange={() => void run(() => updateNote(n.id, { done: !n.done }))} className="size-4 accent-[#cbb073]" />
                    Выполнено
                  </label>
                ) : null}
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

function NoteForm({
  initial,
  students,
  onSave,
  onCancel,
}: {
  initial: NoteInput;
  /** Не задано — ученик уже известен */
  students?: { id: string; name: string }[];
  onSave: (n: NoteInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const [v, setV] = useState<NoteInput>({ student_id: initial.student_id, kind: initial.kind, note_date: initial.note_date, body: initial.body });
  const [busy, setBusy] = useState(false);
  return (
    <form
      aria-label="Заметка"
      className="sp-glass space-y-4 rounded-3xl border border-gold/40 px-5 py-5 sm:px-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!v.body.trim() || busy) return;
        setBusy(true);
        void onSave(v).finally(() => setBusy(false));
      }}
    >
      <div className={`grid gap-4 ${students ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {students ? (
          <div>
            <Label htmlFor="note-student">Ученик</Label>
            <Select id="note-student" value={v.student_id ?? ""} onChange={(e) => setV({ ...v, student_id: e.target.value || null })}>
              <option value="">Без ученика</option>
              {/* ученик ушёл или на паузе — заметка остаётся за ним */}
              {v.student_id && !students.some((s) => s.id === v.student_id) ? <option value={v.student_id}>Бывший ученик</option> : null}
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div>
          <Label htmlFor="note-kind">Что это</Label>
          <Select id="note-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as NoteKind })}>
            {NOTE_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="note-date">Дата</Label>
          <Input id="note-date" type="date" required value={v.note_date} onChange={(e) => setV({ ...v, note_date: e.target.value })} />
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="note-body">Заметка</Label>
          <VoiceButton className="mb-1.5" onText={(t) => setV((p) => ({ ...p, body: appendText(p.body, t) }))} />
        </div>
        <Textarea id="note-body" rows={5} maxLength={10000} autoFocus value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} placeholder={PLACEHOLDER[v.kind]} />
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || !v.body.trim()}>
          {busy ? "Сохраняю…" : "Сохранить"}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Отмена
          </Button>
        ) : null}
      </div>
    </form>
  );
}
