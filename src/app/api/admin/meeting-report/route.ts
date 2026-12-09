import { errorResponse, HttpError, requireAdminCaller } from "@/lib/supabase/admin";
import { buildDraft, deliverDraft, loadFacts, mentorChat, studentGroup, type ReportRow } from "@/lib/meeting-report";
import { botToken, editMessageText, sendMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function meetingIdFrom(v: unknown): string {
  const id = typeof v === "string" ? v : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "bad_request", "Нет встречи");
  return id;
}

/** Отчёт по встрече и группа, куда он уйдёт (для карточки встречи). */
export async function GET(request: Request) {
  try {
    const { admin } = await requireAdminCaller(request);
    const meetingId = meetingIdFrom(new URL(request.url).searchParams.get("meetingId"));
    const { data } = await admin
      .from("meeting_reports")
      .select("status, source, draft, sent_at, sent_text, error, student_id")
      .eq("meeting_id", meetingId)
      .maybeSingle();
    const row = data as (Pick<ReportRow, "status" | "source" | "draft" | "sent_at" | "error" | "student_id"> & { sent_text: string | null }) | null;
    let studentId = row?.student_id;
    if (!studentId) {
      const { data: m } = await admin.from("meetings").select("student_id").eq("id", meetingId).maybeSingle();
      studentId = (m as { student_id: string } | null)?.student_id;
    }
    const group = studentId && botToken() ? await studentGroup(admin, studentId) : null;
    return Response.json({ report: row, group: group ? group.title : null });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * action: "draft" (по умолчанию; после сохранения встречи) | "redo" — написать черновик заново,
 * "send" — отправить текст (можно исправленный) в группу ученика, "skip" — не отправлять.
 * Одобряет ментор на сайте. Если подключён личный чат с ботом — черновик приходит и туда (с кнопками).
 */
export async function POST(request: Request) {
  try {
    const { admin, userId } = await requireAdminCaller(request);
    const body = (await request.json().catch(() => ({}))) as { meetingId?: string; action?: string; text?: string };
    const meetingId = meetingIdFrom(body.meetingId);
    const action = body.action ?? "draft";

    const facts = await loadFacts(admin, meetingId);
    if (!facts) throw new HttpError(404, "not_found", "Встреча не найдена");
    if (facts.format !== "individual") throw new HttpError(400, "not_individual", "Отчёт — только после индивидуальной встречи");

    const { data: existing } = await admin.from("meeting_reports").select("*").eq("meeting_id", meetingId).maybeSingle();
    const prev = existing as ReportRow | null;
    if (prev?.status === "sent") return Response.json({ status: "sent" });

    if (action === "send") {
      const text = (body.text ?? prev?.draft ?? "").trim().slice(0, 3500);
      if (!text) throw new HttpError(400, "empty", "Текст отчёта пустой");
      if (!botToken()) throw new HttpError(400, "no_bot", "Бот не подключён");
      const group = await studentGroup(admin, facts.studentId);
      if (!group) throw new HttpError(400, "no_group", "Группа ученика не подключена к боту: «Родителям» → карточка ученика → «Подключить группу»");
      await sendMessage(group.chatId, text);
      const { error } = await admin.from("meeting_reports").upsert({
        meeting_id: meetingId,
        student_id: facts.studentId,
        draft: text,
        source: prev && text !== prev.draft ? "mentor" : (prev?.source ?? "template"),
        status: "sent",
        sent_at: new Date().toISOString(),
        sent_text: text,
        awaiting_edit: false,
        error: null,
      });
      if (error) throw error;
      if (prev?.mentor_chat_id && prev.mentor_message_id) {
        await editMessageText(prev.mentor_chat_id, prev.mentor_message_id, `✅ Отправлено с сайта в «${group.title}»\n———\n${text}`).catch(() => undefined);
      }
      return Response.json({ status: "sent" });
    }

    if (action === "skip") {
      const { error } = await admin.from("meeting_reports").upsert({
        meeting_id: meetingId,
        student_id: facts.studentId,
        draft: prev?.draft ?? "",
        source: prev?.source ?? "template",
        status: "skipped",
        awaiting_edit: false,
      });
      if (error) throw error;
      if (prev?.mentor_chat_id && prev.mentor_message_id) {
        await editMessageText(prev.mentor_chat_id, prev.mentor_message_id, "Не отправлено (решили на сайте)").catch(() => undefined);
      }
      return Response.json({ status: "skipped" });
    }

    // draft / redo
    const draft = await buildDraft(facts);
    const row = {
      meeting_id: meetingId,
      student_id: facts.studentId,
      draft: draft.text,
      source: draft.source,
      status: "draft" as const,
      awaiting_edit: false,
      error: draft.aiError ? `ИИ не ответил — черновик по шаблону (${draft.aiError})` : null,
      mentor_chat_id: prev?.mentor_chat_id ?? null,
      mentor_message_id: prev?.mentor_message_id ?? null,
    };
    // личный чат с ботом — по желанию: если подключён, черновик с кнопками приходит и туда
    const chatId = botToken() ? await mentorChat(admin, userId) : null;
    if (chatId) {
      try {
        row.mentor_message_id = await deliverDraft(admin, facts, meetingId, chatId, draft.text, prev);
        row.mentor_chat_id = chatId;
      } catch (e) {
        console.error("meeting report: mentor chat", e);
      }
    }
    const { error } = await admin.from("meeting_reports").upsert(row);
    if (error) throw error;
    return Response.json({ status: "draft", source: draft.source, draft: draft.text });
  } catch (err) {
    return errorResponse(err);
  }
}
