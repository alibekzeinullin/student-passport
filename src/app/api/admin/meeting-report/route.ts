import { errorResponse, HttpError, requireAdminCaller } from "@/lib/supabase/admin";
import { buildDraft, deliverDraft, loadFacts, mentorChat, templateReport, type ReportRow } from "@/lib/meeting-report";
import { botToken } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** После сохранения индивидуальной встречи: написать черновик отчёта и прислать ментору в Telegram. */
export async function POST(request: Request) {
  try {
    const { admin, userId } = await requireAdminCaller(request);
    const body = (await request.json().catch(() => ({}))) as { meetingId?: string };
    const meetingId = body.meetingId ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) throw new HttpError(400, "bad_request", "Нет встречи");

    const facts = await loadFacts(admin, meetingId);
    if (!facts) throw new HttpError(404, "not_found", "Встреча не найдена");
    if (facts.format !== "individual") throw new HttpError(400, "not_individual", "Отчёт — только после индивидуальной встречи");

    const { data: existing } = await admin.from("meeting_reports").select("*").eq("meeting_id", meetingId).maybeSingle();
    const prev = existing as ReportRow | null;
    if (prev?.status === "sent") return Response.json({ status: "sent" });

    const chatId = botToken() ? await mentorChat(admin, userId) : null;
    // без чата ментора ИИ не зовём (не тратим запрос): черновик перепишется при «Прислать черновик»
    const draft = chatId ? await buildDraft(facts) : { text: templateReport(facts), source: "template" as const, aiError: undefined };
    const base = {
      meeting_id: meetingId,
      student_id: facts.studentId,
      draft: draft.text,
      source: draft.source,
      status: "draft" as const,
      awaiting_edit: false,
    };

    if (!chatId) {
      const error = botToken()
        ? "Подключите Telegram: «Родителям» → «Напоминания в Telegram» → «Подключить», затем «Прислать черновик»"
        : "Бот не подключён";
      const { error: dbErr } = await admin.from("meeting_reports").upsert({ ...base, error, mentor_chat_id: null, mentor_message_id: null });
      if (dbErr) throw dbErr;
      return Response.json({ status: "not_linked", message: error });
    }

    const note = draft.aiError ? `(ИИ не ответил — черновик по шаблону: ${draft.aiError})` : "";
    const messageId = await deliverDraft(admin, facts, meetingId, chatId, draft.text, prev, note);
    const { error: dbErr } = await admin
      .from("meeting_reports")
      .upsert({ ...base, error: null, mentor_chat_id: chatId, mentor_message_id: messageId });
    if (dbErr) throw dbErr;
    return Response.json({ status: "draft", source: draft.source });
  } catch (err) {
    return errorResponse(err);
  }
}
