"use client";

import { createClient } from "@/lib/supabase/client";

/** Личные заметки ментора: база отдаёт их только автору. */
export type NoteKind = "parents" | "request" | "remark" | "advice";

export const NOTE_KINDS: { id: NoteKind; label: string }[] = [
  { id: "parents", label: "Встреча с родителями" },
  { id: "request", label: "Просьба" },
  { id: "remark", label: "Замечание" },
  { id: "advice", label: "Совет" },
];

export interface PrivateNote {
  id: string;
  student_id: string | null;
  kind: NoteKind;
  note_date: string;
  body: string;
  done: boolean;
}

export type NoteInput = Pick<PrivateNote, "student_id" | "kind" | "note_date" | "body">;

const COLS = "id, student_id, kind, note_date, body, done";

/** studentId не задан — все мои заметки. */
export async function loadNotes(studentId?: string): Promise<PrivateNote[]> {
  let q = createClient().from("private_notes").select(COLS).order("note_date", { ascending: false }).order("created_at", { ascending: false });
  if (studentId) q = q.eq("student_id", studentId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data as PrivateNote[]) ?? [];
}

export async function createNote(n: NoteInput): Promise<void> {
  const { error } = await createClient().from("private_notes").insert({ ...n, body: n.body.trim() });
  if (error) throw new Error(error.message);
}

export async function updateNote(id: string, patch: Partial<NoteInput & { done: boolean }>): Promise<void> {
  const { data, error } = await createClient().from("private_notes").update(patch).eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Заметка не найдена");
}

export async function deleteNote(id: string): Promise<void> {
  const { error } = await createClient().from("private_notes").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
