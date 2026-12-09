"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { callApi } from "@/lib/api-client";

interface Row {
  status: "draft" | "sent" | "skipped";
  source: string;
  sent_at: string | null;
  error: string | null;
  draft: string;
}

/** Ментору в карточке индивидуальной встречи: что с коротким отчётом в Telegram. */
export function MeetingReportStatus({ meetingId }: { meetingId: string }) {
  const [row, setRow] = useState<Row | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const fetchRow = useCallback(async (): Promise<Row | null> => {
    const { data, error } = await createClient()
      .from("meeting_reports")
      .select("status, source, sent_at, error, draft")
      .eq("meeting_id", meetingId)
      .maybeSingle();
    return error ? null : ((data as Row | null) ?? null);
  }, [meetingId]);

  const load = async () => setRow(await fetchRow());

  useEffect(() => {
    let cancelled = false;
    fetchRow().then((r) => {
      if (!cancelled) setRow(r);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchRow]);

  const resend = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await callApi<{ status: string; message?: string }>("/api/admin/meeting-report", "POST", { meetingId });
      setMsg(r.status === "draft" ? "Черновик у вас в Telegram" : (r.message ?? ""));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Не получилось");
    }
    await load();
    setBusy(false);
  };

  if (row === undefined) return null;
  // ментор ещё не подключил личный чат с ботом — объясняем по-человечески и ведём на страницу подключения
  if (row?.status === "draft" && row.error?.startsWith("Подключите Telegram")) {
    return (
      <div className="space-y-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs" data-testid="meeting-report-status">
        <p className="text-navy">
          Отчёт родителям готов, но бот не знает, куда прислать вам черновик: ваш личный Telegram ещё не подключён.
          Подключите один раз — дальше черновики будут приходить сами после каждой индивидуальной встречи.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/admin/reports#mentor-telegram" className="rounded-full border border-gold/40 px-2 py-0.5 text-gold hover:bg-gold/10">
            1. Подключить Telegram →
          </a>
          <button
            type="button"
            onClick={resend}
            disabled={busy}
            className="rounded-full border border-white/15 px-2 py-0.5 text-navy hover:bg-white/5 disabled:opacity-50"
          >
            {busy ? "Готовлю…" : "2. Прислать черновик"}
          </button>
          {msg && !msg.startsWith("Подключите Telegram") ? <span className="text-muted">{msg}</span> : null}
        </div>
      </div>
    );
  }
  let text = "Отчёт родителям не готовили";
  if (row?.status === "sent") {
    text = `✅ Отчёт отправлен в группу${row.sent_at ? ` · ${new Date(row.sent_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}`;
  } else if (row?.status === "skipped") {
    text = "Отчёт решили не отправлять";
  } else if (row?.error) {
    text = `Отчёт: ${row.error}`;
  } else if (row) {
    text = "Отчёт: черновик ждёт вашего «Отправить» в Telegram";
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs" data-testid="meeting-report-status">
      <span className="text-navy">{text}</span>
      {row?.status !== "sent" ? (
        <button
          type="button"
          onClick={resend}
          disabled={busy}
          className="rounded-full border border-gold/40 px-2 py-0.5 text-gold hover:bg-gold/10 disabled:opacity-50"
        >
          {busy ? "Готовлю…" : row ? "Прислать черновик ещё раз" : "Прислать черновик"}
        </button>
      ) : null}
      {msg && msg !== row?.error ? <span className="text-muted">{msg}</span> : null}
    </div>
  );
}
