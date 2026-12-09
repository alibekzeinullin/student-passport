import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { editMessageText, sendMessage, type InlineButton } from "@/lib/telegram";

/**
 * Короткий отчёт после индивидуальной встречи.
 * Сервер собирает факты встречи → ИИ пишет вступление (что обсудили, планы), а домашку и итог прошлой
 * домашки сервер дописывает сам из базы (чтобы ИИ не мог ошибиться в заданиях и сроках).
 * Без ключа ИИ (ANTHROPIC_API_KEY) — тот же отчёт по шаблону.
 * Черновик уходит ментору в личный чат с ботом; в группу ученика — только после «Отправить».
 */

export interface ReportRow {
  meeting_id: string;
  student_id: string;
  draft: string;
  source: "ai" | "template" | "mentor";
  status: "draft" | "sent" | "skipped";
  mentor_chat_id: number | null;
  mentor_message_id: number | null;
  awaiting_edit: boolean;
  sent_at: string | null;
  error: string | null;
}

interface Facts {
  studentId: string;
  firstName: string;
  lastName: string;
  date: string;
  format: string;
  attendance: "present" | "late" | "absent" | null;
  summary: string;
  homeworkText: string;
  parentWin: string;
  parentFocus: string;
  parentHelp: string;
  checked: { title: string; grade: "x" | number }[];
  open: { title: string; due: string | null }[];
}

const NUM = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];

function fmtDay(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
}

function fmtShort(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" }).replace(".", "");
}

export async function loadFacts(admin: SupabaseClient, meetingId: string): Promise<Facts | null> {
  const { data: m } = await admin
    .from("meetings")
    .select("id, student_id, meeting_date, format, attendance, summary, homework")
    .eq("id", meetingId)
    .maybeSingle();
  if (!m) return null;
  const meeting = m as { student_id: string; meeting_date: string; format: string; attendance: Facts["attendance"]; summary: string | null; homework: string | null };
  const [{ data: s }, { data: n }, { data: items }] = await Promise.all([
    admin.from("students").select("first_name, last_name").eq("id", meeting.student_id).maybeSingle(),
    admin.from("meeting_mentor_notes").select("parent_win, parent_focus, parent_help").eq("meeting_id", meetingId).maybeSingle(),
    admin
      .from("homework_items")
      .select("assignment_id, due_date, mentor_mark, quality, meeting_id")
      .eq("student_id", meeting.student_id),
  ]);
  const rows = (items as { assignment_id: string; due_date: string | null; mentor_mark: string | null; quality: number | null; meeting_id: string | null }[] | null) ?? [];
  const ids = [...new Set(rows.map((r) => r.assignment_id))];
  const titles = new Map<string, string>();
  if (ids.length) {
    const { data: a } = await admin.from("homework_assignments").select("id, title").in("id", ids);
    for (const r of (a as { id: string; title: string }[] | null) ?? []) titles.set(r.id, r.title);
  }
  const checked = rows
    .filter((r) => r.meeting_id === meetingId && r.mentor_mark)
    .map((r) => ({ title: titles.get(r.assignment_id) ?? "", grade: r.mentor_mark === "done" ? (r.quality ?? 3) : ("x" as const) }));
  const open = rows
    .filter((r) => r.mentor_mark !== "done")
    .map((r) => ({ title: titles.get(r.assignment_id) ?? "", due: r.due_date }))
    .filter((r) => r.title)
    .sort((x, y) => (x.due ?? "9999").localeCompare(y.due ?? "9999"));
  const st = (s as { first_name: string; last_name: string } | null) ?? { first_name: "", last_name: "" };
  const notes = (n as { parent_win: string | null; parent_focus: string | null; parent_help: string | null } | null) ?? null;
  return {
    studentId: meeting.student_id,
    firstName: st.first_name?.trim() || "ученик",
    lastName: st.last_name?.trim() ?? "",
    date: meeting.meeting_date,
    format: meeting.format,
    attendance: meeting.attendance,
    summary: (meeting.summary ?? "").trim(),
    homeworkText: (meeting.homework ?? "").trim(),
    parentWin: (notes?.parent_win ?? "").trim(),
    parentFocus: (notes?.parent_focus ?? "").trim(),
    parentHelp: (notes?.parent_help ?? "").trim(),
    checked,
    open,
  };
}

/** Домашка и итог прошлой — всегда из базы, одинаково для ИИ и шаблона. */
function factsBlock(f: Facts): string[] {
  const out: string[] = [];
  const list = f.open.length
    ? f.open.map((t) => ({ text: t.title, due: t.due }))
    : f.homeworkText
      ? f.homeworkText.split("\n").map((l) => l.replace(/^\s*[-•\d.)]+\s*/, "").trim()).filter(Boolean).map((text) => ({ text, due: null as string | null }))
      : [];
  if (list.length) {
    const dues = [...new Set(list.map((t) => t.due).filter(Boolean))] as string[];
    const head = dues.length === 1 ? `Домашка до ${fmtDay(dues[0])}:` : "Домашка:";
    out.push("", head);
    list.forEach((t, i) => {
      const due = dues.length > 1 && t.due ? ` — до ${fmtShort(t.due)}` : "";
      out.push(`${NUM[i] ?? `${i + 1}.`} ${t.text}${due}`);
    });
  }
  if (f.checked.length) {
    const done = f.checked.filter((c) => c.grade !== "x") as { grade: number }[];
    const q = done.length ? Math.round((done.reduce((a, c) => a + c.grade, 0) / done.length) * 10) / 10 : null;
    out.push("", `Прошлая домашка: сделано ${done.length} из ${f.checked.length}${q !== null ? `, качество ${String(q).replace(".", ",")} из 5` : ""}.`);
  }
  return out;
}

function withClosing(lines: string[]): string {
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return `${text} 💡`;
}

export function templateReport(f: Facts): string {
  // без склонения имени: «с Ернияз» / «Ернияз не было» звучат неправильно
  const out: string[] = [`Салем! Индивидуальная встреча · ${f.firstName} · ${fmtDay(f.date)}`];
  if (f.attendance === "absent") {
    out.push("Сегодня встреча не состоялась — договоримся о новом времени.");
    return withClosing([...out, ...factsBlock({ ...f, checked: [] })]);
  }
  if (f.attendance === "late") out.push("Встреча началась с опозданием.");
  if (f.summary) out.push("", `Что обсудили: ${f.summary}`);
  if (f.parentFocus) out.push("", `Дальше работаем над: ${f.parentFocus}`);
  if (f.parentHelp) out.push("", `Чем помочь дома: ${f.parentHelp}`);
  return withClosing([...out, ...factsBlock(f)]);
}

const SYSTEM = `Ты пишешь от лица ментора программы TODAY Scholars короткое сообщение в Telegram-группу,
где состоят родители и сам ученик (школьник 8–10 класса), сразу после индивидуальной встречи с ним.

Напиши ТОЛЬКО вступительную часть: приветствие и 2–4 предложения о том, что обсудили на встрече и какие дальше планы.
Домашку, сроки и оценки не пиши — их добавят отдельно.

Правила:
- Начни с «Салем!».
- Только факты из заметок ментора. Ничего не придумывай и не додумывай: ни тем, ни оценок, ни обещаний. Чего нет в заметках — не упоминай.
- Спокойный, простой, тёплый тон, без пафоса и без восторгов. Без жирного, без markdown, без списков, без эмодзи.
- К группе обращайся на «вы». Об ученике — в третьем лице по имени. Род по имени; если по имени непонятно — строй фразы так, чтобы род не был нужен.
- Если ментор написал заметки сокращённо или на смеси языков — перескажи по-русски понятными для родителей словами.
- Если есть пункт «чем помочь дома» — последним предложением мягко попроси об этом родителей.
- До 450 символов. Выведи только текст сообщения, без пояснений.`;

function aiInput(f: Facts): string {
  const lines = [`Ученик: ${f.firstName}`, `Дата встречи: ${fmtDay(f.date)}`];
  if (f.attendance === "late") lines.push("Пришёл с опозданием.");
  if (f.summary) lines.push(`Заметки ментора — что обсудили: ${f.summary}`);
  if (f.parentWin) lines.push(`Что получилось: ${f.parentWin}`);
  if (f.parentFocus) lines.push(`Над чем работаем дальше: ${f.parentFocus}`);
  if (f.parentHelp) lines.push(`Чем родители могут помочь дома: ${f.parentHelp}`);
  return lines.join("\n");
}

export function aiAvailable(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

async function aiIntro(f: Facts): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("no key");
  // ANTHROPIC_API_BASE — только для локальных тестов (поддельный ИИ); в Vercel не задаётся.
  const base = process.env.ANTHROPIC_API_BASE?.trim() || "https://api.anthropic.com";
  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      // своя переменная: ANTHROPIC_MODEL (по умолчанию Haiku) — для загрузки тестов; русский текст родителям лучше пишет Sonnet
      model: process.env.ANTHROPIC_REPORT_MODEL?.trim() || "claude-sonnet-5-5",
      max_tokens: 600,
      system: SYSTEM,
      messages: [{ role: "user", content: aiInput(f) }],
    }),
    signal: AbortSignal.timeout(25_000),
  });
  const json = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `ИИ: HTTP ${res.status}`);
  const text = (json.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
  if (!text) throw new Error("ИИ вернул пустой ответ");
  return text.replace(/\*\*/g, "");
}

/** Черновик: ИИ, если есть ключ и есть что пересказать; иначе шаблон. */
export async function buildDraft(f: Facts): Promise<{ text: string; source: "ai" | "template"; aiError?: string }> {
  const hasNotes = Boolean(f.summary || f.parentWin || f.parentFocus || f.parentHelp);
  if (f.attendance !== "absent" && hasNotes && aiAvailable()) {
    try {
      const intro = await aiIntro(f);
      return { text: withClosing([intro, ...factsBlock(f)]), source: "ai" };
    } catch (err) {
      return { text: templateReport(f), source: "template", aiError: err instanceof Error ? err.message : String(err) };
    }
  }
  return { text: templateReport(f), source: "template" };
}

export function draftButtons(meetingId: string, canSend: boolean): InlineButton[][] {
  const rows: InlineButton[][] = [];
  if (canSend) rows.push([{ text: "✅ Отправить", callback_data: `mrs:${meetingId}` }]);
  rows.push([
    { text: "✏️ Изменить", callback_data: `mre:${meetingId}` },
    ...(aiAvailable() ? [{ text: "🔄 Переписать", callback_data: `mrr:${meetingId}` }] : []),
  ]);
  rows.push([{ text: "Не отправлять", callback_data: `mrx:${meetingId}` }]);
  return rows;
}

export function draftMessage(f: Pick<Facts, "firstName" | "lastName" | "date">, text: string, groupTitle: string | null, note = ""): string {
  const head = `Черновик отчёта · ${`${f.firstName} ${f.lastName}`.trim()} · ${fmtShort(f.date)}`;
  const where = groupTitle ? `Уйдёт в группу «${groupTitle}».` : "⚠️ Группа ученика не подключена к боту — скопируйте текст вручную.";
  return [head, where, note, "———", text].filter(Boolean).join("\n");
}

export async function studentGroup(admin: SupabaseClient, studentId: string): Promise<{ chatId: number; title: string } | null> {
  const { data } = await admin.from("student_telegram").select("chat_id, chat_title").eq("student_id", studentId).maybeSingle();
  const row = data as { chat_id: number | null; chat_title: string | null } | null;
  return row?.chat_id ? { chatId: Number(row.chat_id), title: row.chat_title || "группа ученика" } : null;
}

export async function mentorChat(admin: SupabaseClient, userId: string): Promise<number | null> {
  const { data } = await admin.from("mentor_telegram").select("chat_id").eq("user_id", userId).maybeSingle();
  const id = (data as { chat_id: number | null } | null)?.chat_id;
  return id ? Number(id) : null;
}

/** Прислать ментору (новый) черновик. Старое сообщение с кнопками гасится. */
export async function deliverDraft(
  admin: SupabaseClient,
  f: Facts,
  meetingId: string,
  chatId: number,
  text: string,
  prev: Pick<ReportRow, "mentor_chat_id" | "mentor_message_id"> | null,
  note = "",
): Promise<number> {
  const group = await studentGroup(admin, f.studentId);
  if (prev?.mentor_chat_id && prev.mentor_message_id) {
    await editMessageText(prev.mentor_chat_id, prev.mentor_message_id, "Этот черновик заменён новым — он ниже.").catch(() => undefined);
  }
  const sent = await sendMessage(chatId, draftMessage(f, text, group?.title ?? null, note), draftButtons(meetingId, Boolean(group)));
  return sent.message_id;
}

async function rowFor(admin: SupabaseClient, meetingId: string): Promise<ReportRow | null> {
  const { data } = await admin.from("meeting_reports").select("*").eq("meeting_id", meetingId).maybeSingle();
  return (data as ReportRow | null) ?? null;
}

/**
 * Кнопки под черновиком: mrs — отправить, mre — изменить, mrr — переписать ИИ, mrx — не отправлять.
 * Срабатывают только на последнем черновике и только в том чате, куда он ушёл.
 * Возвращает текст всплывающего ответа или null, если кнопка не наша.
 */
export async function handleReportButton(
  admin: SupabaseClient,
  data: string,
  chatId: number | undefined,
  messageId: number | undefined,
): Promise<string | null> {
  const m = data.match(/^mr([serx]):([0-9a-f-]{36})$/i);
  if (!m) return null;
  const [, kind, meetingId] = m;
  const row = await rowFor(admin, meetingId);
  if (!row || !chatId || Number(row.mentor_chat_id) !== chatId || Number(row.mentor_message_id) !== messageId) {
    return "Этот черновик устарел";
  }
  if (row.status === "sent") return "Уже отправлено";
  const facts = await loadFacts(admin, meetingId);
  if (!facts) return "Встреча удалена";
  const group = await studentGroup(admin, row.student_id);

  if (kind === "s") {
    if (!group) return "Группа ученика не подключена к боту";
    await sendMessage(group.chatId, row.draft);
    await admin
      .from("meeting_reports")
      .update({ status: "sent", sent_at: new Date().toISOString(), sent_text: row.draft, awaiting_edit: false, error: null })
      .eq("meeting_id", meetingId);
    await editMessageText(chatId, messageId as number, `✅ Отправлено в «${group.title}»\n———\n${row.draft}`);
    return "Отправлено";
  }

  if (kind === "x") {
    await admin.from("meeting_reports").update({ status: "skipped", awaiting_edit: false }).eq("meeting_id", meetingId);
    await editMessageText(chatId, messageId as number, `Не отправлено · ${facts.firstName} ${facts.lastName}`.trim());
    return "Хорошо, не отправляю";
  }

  if (kind === "e") {
    // ждём исправленный текст следующим сообщением в этом чате
    await admin.from("meeting_reports").update({ awaiting_edit: false }).eq("mentor_chat_id", chatId).eq("awaiting_edit", true);
    await admin.from("meeting_reports").update({ awaiting_edit: true, status: "draft" }).eq("meeting_id", meetingId);
    await sendMessage(chatId, "Пришлите исправленный текст одним сообщением — он заменит черновик. Можно скопировать черновик выше, поправить и отправить.");
    return "Жду исправленный текст";
  }

  // переписать заново
  const draft = await buildDraft(facts);
  const note = draft.aiError ? `(ИИ не ответил — черновик по шаблону: ${draft.aiError})` : "";
  await admin
    .from("meeting_reports")
    .update({ draft: draft.text, source: draft.source, status: "draft", awaiting_edit: false })
    .eq("meeting_id", meetingId);
  await editMessageText(chatId, messageId as number, draftMessage(facts, draft.text, group?.title ?? null, note), draftButtons(meetingId, Boolean(group)));
  return "Переписал";
}

/** Текст от ментора после «Изменить» становится новым черновиком. true — сообщение обработано. */
export async function handleReportEdit(admin: SupabaseClient, chatId: number, text: string): Promise<boolean> {
  const { data } = await admin
    .from("meeting_reports")
    .select("*")
    .eq("mentor_chat_id", chatId)
    .eq("awaiting_edit", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = data as ReportRow | null;
  if (!row || row.status === "sent") return false;
  const facts = await loadFacts(admin, row.meeting_id);
  if (!facts) return false;
  const clean = text.trim().slice(0, 3500);
  const messageId = await deliverDraft(admin, facts, row.meeting_id, chatId, clean, row);
  await admin
    .from("meeting_reports")
    .update({ draft: clean, source: "mentor", status: "draft", awaiting_edit: false, mentor_message_id: messageId })
    .eq("meeting_id", row.meeting_id);
  return true;
}
