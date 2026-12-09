"use client";

import { useCallback, useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";

interface Report {
  status: "draft" | "sent" | "skipped";
  source: string;
  draft: string;
  sent_at: string | null;
  sent_text: string | null;
  error: string | null;
}

interface State {
  report: Report | null;
  group: string | null;
}

/**
 * Отчёт родителям после индивидуальной встречи — прямо в карточке встречи:
 * черновик можно поправить и отправить в Telegram-группу ученика одной кнопкой.
 */
export function MeetingReportStatus({ meetingId }: { meetingId: string }) {
  const [state, setState] = useState<State | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "draft" | "send" | "skip">("");
  const [msg, setMsg] = useState("");

  const fetchState = useCallback(
    () => callApi<State>(`/api/admin/meeting-report?meetingId=${meetingId}`, "GET"),
    [meetingId],
  );

  useEffect(() => {
    let cancelled = false;
    fetchState().then(
      (s) => {
        if (cancelled) return;
        setState(s);
        setText(s.report?.draft ?? "");
      },
      () => {
        if (!cancelled) setState({ report: null, group: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [fetchState]);

  const run = async (action: "draft" | "redo" | "send" | "skip") => {
    setBusy(action === "redo" ? "draft" : action);
    setMsg("");
    try {
      await callApi("/api/admin/meeting-report", "POST", { meetingId, action, text: action === "send" ? text : undefined });
      const s = await fetchState();
      setState(s);
      setText(s.report?.draft ?? "");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Не получилось");
    }
    setBusy("");
  };

  if (!state) return null;
  const { report, group } = state;
  const box = "space-y-2 rounded-xl border border-gold/20 bg-white/[0.03] px-3 py-3 text-sm";
  const chip = "rounded-full border px-3 py-1 text-xs disabled:opacity-50";

  if (report?.status === "sent") {
    return (
      <details className={box} data-testid="meeting-report-status">
        <summary className="cursor-pointer text-navy">
          ✅ Отчёт отправлен родителям{group ? ` в «${group}»` : ""}
          {report.sent_at
            ? ` · ${new Date(report.sent_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
            : ""}
        </summary>
        <p className="whitespace-pre-line text-navy/80">{report.sent_text ?? report.draft}</p>
      </details>
    );
  }

  if (!report || report.status === "skipped") {
    return (
      <div className={`${box} flex flex-wrap items-center gap-2`} data-testid="meeting-report-status">
        <span className="text-navy">{report ? "Отчёт решили не отправлять." : "Отчёт родителям не готовили."}</span>
        <button type="button" onClick={() => void run("draft")} disabled={!!busy} className={`${chip} border-gold/40 text-gold hover:bg-gold/10`}>
          {busy === "draft" ? "Пишу…" : "Написать отчёт"}
        </button>
        {msg ? <span className="text-xs text-burgundy">{msg}</span> : null}
      </div>
    );
  }

  return (
    <div className={box} data-testid="meeting-report-status">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Отчёт родителям · черновик</p>
      {report.error ? <p className="text-xs text-muted">{report.error}</p> : null}
      <textarea
        aria-label="Текст отчёта родителям"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(14, Math.max(6, text.split("\n").length + 1))}
        className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-navy"
      />
      {group ? (
        <p className="text-xs text-muted">Уйдёт в Telegram-группу «{group}». Текст можно поправить перед отправкой.</p>
      ) : (
        <p className="text-xs text-burgundy">
          Группа ученика не подключена к боту — подключите её на странице «Родителям» (карточка ученика → «Подключить группу»)
          или скопируйте текст вручную.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {group ? (
          <button
            type="button"
            onClick={() => void run("send")}
            disabled={!!busy || !text.trim()}
            className={`${chip} border-emerald-400/50 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20`}
          >
            {busy === "send" ? "Отправляю…" : "✅ Отправить в группу"}
          </button>
        ) : null}
        <button type="button" onClick={() => void run("redo")} disabled={!!busy} className={`${chip} border-white/15 text-navy hover:bg-white/5`}>
          {busy === "draft" ? "Пишу…" : "🔄 Переписать"}
        </button>
        <button type="button" onClick={() => void run("skip")} disabled={!!busy} className={`${chip} border-white/15 text-muted hover:bg-white/5`}>
          Не отправлять
        </button>
        {msg ? <span className="text-xs text-burgundy">{msg}</span> : null}
      </div>
    </div>
  );
}
