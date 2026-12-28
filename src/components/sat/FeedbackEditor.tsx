"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useDraft } from "@/lib/draft";
import { SAT_COLORS } from "@/lib/sat-colors";
import { canWriteSatFeedback, FEEDBACK_MAX, loadSatFeedback, saveSatFeedback, type SatFeedback } from "@/lib/sat-feedback";

type Subject = "verbal" | "math";
const LABEL: Record<Subject, string> = { verbal: "Verbal", math: "Math" };

function fill(list: string[] | undefined): string[] {
  const out = [...(list ?? [])];
  while (out.length < FEEDBACK_MAX) out.push("");
  return out.slice(0, FEEDBACK_MAX);
}

/**
 * «Сильные стороны / точки роста» ученика — до трёх пунктов, отдельно Verbal и Math.
 * Учитель с предметом правит свой предмет, старший учитель / куратор / руководитель — оба; ученик видит в кабинете.
 */
export function FeedbackEditor({ studentId }: { studentId: string }) {
  const [list, setList] = useState<SatFeedback[] | null>(null);
  const [can, setCan] = useState<Record<Subject, boolean>>({ verbal: false, math: false });
  const [subject, setSubject] = useState<Subject>("verbal");
  // правки до сохранения: «ученик и предмет» → списки; без правок показываем то, что в базе
  const [drafts, setDrafts] = useDraft<Partial<Record<Subject, { strengths: string[]; growth: string[] }>>>(`feedback:${studentId}`, {});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadSatFeedback(studentId), canWriteSatFeedback(studentId, "verbal"), canWriteSatFeedback(studentId, "math")]).then(([fb, v, m]) => {
      if (cancelled) return;
      setList(fb);
      setCan({ verbal: v, math: m });
      const first: Subject = v ? "verbal" : m ? "math" : "verbal";
      setSubject(first);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const pick = (s: Subject) => {
    setSubject(s);
    setMsg("");
  };

  if (!list) return null;
  const editable = can[subject];
  const cur = list.find((f) => f.subject === subject);
  const strengths = drafts[subject]?.strengths ?? fill(cur?.strengths);
  const growth = drafts[subject]?.growth ?? fill(cur?.growth);
  const setStrengths = (v: string[]) => setDrafts((d) => ({ ...d, [subject]: { strengths: v, growth } }));
  const setGrowth = (v: string[]) => setDrafts((d) => ({ ...d, [subject]: { strengths, growth: v } }));

  const save = async () => {
    setBusy(true);
    setMsg("");
    try {
      await saveSatFeedback(studentId, subject, strengths, growth);
      const fb = await loadSatFeedback(studentId);
      setList(fb);
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== subject)));
      setMsg("Сохранено — ученик видит в кабинете");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const column = (title: string, values: string[], set: (v: string[]) => void, prefix: string) => (
    <div>
      <p className="text-sm font-semibold text-navy">{title}</p>
      <div className="mt-1.5 space-y-1.5">
        {values.map((v, i) => (
          <input
            key={i}
            value={v}
            disabled={!editable}
            maxLength={200}
            onChange={(e) => set(values.map((x, k) => (k === i ? e.target.value : x)))}
            placeholder={`${i + 1}.`}
            aria-label={`${prefix} ${i + 1} (${LABEL[subject]})`}
            className="w-full rounded-xl border border-navy/15 bg-white px-3 py-1.5 text-sm text-navy outline-none focus:border-gold disabled:bg-navy/[0.03] disabled:text-muted"
          />
        ))}
      </div>
    </div>
  );

  return (
    <section className="mt-4 rounded-2xl border border-burgundy/20 bg-burgundy/[0.04] px-4 py-3" aria-label="Сильные стороны и точки роста">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs uppercase tracking-[0.12em] text-muted">Сильные стороны и точки роста · видит ученик</p>
        <div role="group" aria-label="Предмет" className="flex gap-1">
          {(["verbal", "math"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => pick(s)}
              aria-pressed={subject === s}
              className="rounded-full border px-3 py-0.5 text-xs font-semibold"
              style={subject === s ? { background: SAT_COLORS[s], borderColor: SAT_COLORS[s], color: "#fff" } : { borderColor: `${SAT_COLORS[s]}66`, color: SAT_COLORS[s] }}
            >
              {LABEL[s]}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {column("Сильные стороны", strengths, setStrengths, "Сильная сторона")}
        {column("Точки роста", growth, setGrowth, "Точка роста")}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {editable ? (
          <Button type="button" onClick={() => void save()} disabled={busy}>
            {busy ? "Сохраняю…" : `Сохранить ${LABEL[subject]}`}
          </Button>
        ) : (
          <span className="text-xs text-muted">Это пишет учитель {LABEL[subject]} группы.</span>
        )}
        {cur?.author_name ? (
          <span className="text-xs text-muted">
            {cur.author_name} · {new Date(cur.updated_at).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}
          </span>
        ) : null}
        {msg ? (
          <span role="status" className="text-xs text-navy">
            {msg}
          </span>
        ) : null}
      </div>
    </section>
  );
}
