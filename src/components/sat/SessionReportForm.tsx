"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea } from "@/components/ui/Field";
import { useDraft } from "@/lib/draft";

export interface SessionFields {
  held_on: string;
  topic: string;
  duration: string;
  feedback: string;
}

/** Что проходили, сколько длилось и общая обратная связь. Недописанное не пропадает при переходе на другую страницу. */
export function SessionReportForm({
  draftKey,
  initial,
  today,
  submitLabel,
  children,
  onSubmit,
  onCancel,
}: {
  draftKey: string;
  initial: SessionFields;
  today: string;
  submitLabel: string;
  /** поля над темой: вид, группа, ученики */
  children?: React.ReactNode;
  onSubmit: (v: { held_on: string; topic: string; duration_min: number; feedback: string }) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [v, setV, forget] = useDraft<SessionFields>(draftKey, initial);
  const [busy, setBusy] = useState(false);
  const minutes = Number(v.duration);
  const ready = v.held_on && v.held_on <= today && v.topic.trim() && minutes >= 5 && minutes <= 600;
  return (
    <form
      className="grid gap-3 rounded-2xl border border-gold/30 px-4 py-4 sm:grid-cols-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        if (await onSubmit({ held_on: v.held_on, topic: v.topic, duration_min: minutes, feedback: v.feedback })) forget();
        setBusy(false);
      }}
    >
      {children}
      <div className="sm:col-span-2">
        <Label htmlFor={`${draftKey}-date`}>Дата</Label>
        <Input id={`${draftKey}-date`} type="date" max={today} value={v.held_on} onChange={(e) => setV({ ...v, held_on: e.target.value })} required />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={`${draftKey}-dur`}>Длительность, минут</Label>
        <Input id={`${draftKey}-dur`} inputMode="numeric" value={v.duration} onChange={(e) => setV({ ...v, duration: e.target.value.replace(/\D/g, "").slice(0, 3) })} placeholder="60" required />
      </div>
      <div className="sm:col-span-6">
        <Label htmlFor={`${draftKey}-topic`}>Тема — что проходили</Label>
        <Input id={`${draftKey}-topic`} value={v.topic} maxLength={500} onChange={(e) => setV({ ...v, topic: e.target.value })} placeholder="Например: Boundaries — точка с запятой и двоеточие" required />
      </div>
      <div className="sm:col-span-6">
        <Label htmlFor={`${draftKey}-fb`}>Общая обратная связь</Label>
        <Textarea id={`${draftKey}-fb`} value={v.feedback} onChange={(e) => setV({ ...v, feedback: e.target.value })} className="min-h-24" placeholder="Как прошло, что поняли, над чем ещё поработать" />
        <p className="mt-1 text-xs text-muted">Видят только учителя, кураторы и руководители SAT.</p>
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-6">
        <Button type="submit" disabled={busy || !ready}>
          {busy ? "Сохраняю…" : submitLabel}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              forget();
              onCancel();
            }}
          >
            Отмена
          </Button>
        ) : null}
      </div>
    </form>
  );
}
