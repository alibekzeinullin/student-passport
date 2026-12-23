"use client";

import { useMemo, useState } from "react";
import type { Skill, SkillStatus } from "@/lib/types";
import { OTHER_SKILL_GROUP, SKILL_GROUPS, SKILLS_SOURCE } from "@/lib/default-skills";

const NEXT: Record<SkillStatus, SkillStatus> = {
  "К освоению": "В процессе",
  "В процессе": "Освоен",
  Освоен: "К освоению",
};

const STATUS_TONE: Record<SkillStatus, string> = {
  "К освоению": "bg-white/[0.06] text-muted",
  "В процессе": "bg-gold/15 text-gold",
  Освоен: "bg-emerald-400/15 text-emerald-300",
};

type Mode = "admin" | "student" | "parent";
type Round = 1 | 2;

function Dots({
  first,
  second,
  onPick,
  label,
}: {
  first: number | null | undefined;
  second: number | null | undefined;
  onPick?: (value: number | null) => void;
  label: string;
}) {
  const a = first ?? 0;
  const b = second ?? 0;
  return (
    <div className="flex items-center gap-1.5" role={onPick ? "group" : undefined} aria-label={label}>
      {[1, 2, 3, 4, 5].map((i) => {
        const tone = i <= a ? "bg-navy-soft" : i <= b ? "bg-gold" : "bg-white/10";
        const dot = <span className={`block size-3.5 rounded-full ${tone}`} />;
        return onPick ? (
          <button
            key={i}
            type="button"
            onClick={() => onPick(i)}
            aria-label={`${label}: ${i} из 5`}
            className="grid size-6 place-items-center rounded-full transition hover:bg-white/10"
          >
            {dot}
          </button>
        ) : (
          <span key={i} className="grid size-6 place-items-center">
            {dot}
          </span>
        );
      })}
      {b > a && a > 0 ? <span className="ml-1 text-xs font-semibold text-emerald-300">+{b - a}</span> : null}
    </div>
  );
}

/** Навыки по группам: статус, самооценка (1-я и 2-я за год), оценка ментора, доказательство. */
export function SkillsBoard({
  skills,
  mode,
  onChange,
}: {
  skills: Skill[];
  mode: Mode;
  onChange?: (skills: Skill[]) => void;
}) {
  const editable = Boolean(onChange) && mode !== "parent";
  const hasSecond = skills.some((s) => typeof s.self2 === "number" || typeof s.mentor2 === "number");
  const [round, setRound] = useState<Round>(hasSecond ? 2 : 1);
  const [adding, setAdding] = useState("");

  const groups = useMemo(() => {
    const names = [...SKILL_GROUPS, OTHER_SKILL_GROUP] as string[];
    return names
      .map((g) => ({ name: g, items: skills.filter((s) => (s.group ?? OTHER_SKILL_GROUP) === g) }))
      .filter((g) => g.items.length > 0);
  }, [skills]);

  const patch = (id: string, p: Partial<Skill>) => onChange?.(skills.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const selfKey = round === 1 ? "self1" : "self2";
  const mentorKey = round === 1 ? "mentor1" : "mentor2";

  const addSkill = () => {
    const name = adding.trim();
    if (!name || !onChange) return;
    onChange([
      ...skills,
      { id: `sk-${Date.now().toString(36)}`, name, status: "К освоению", notes: "", group: OTHER_SKILL_GROUP, program: false, proof: "" },
    ]);
    setAdding("");
  };

  return (
    <div className="sp-glass rounded-3xl border px-4 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="text-sm text-muted">
          Топ навыков работодателей по {SKILLS_SOURCE} и навыки программы{" "}
          <span className="rounded border border-gold/50 px-1 text-[11px] font-semibold text-gold">TS</span>. Оцениваем 2 раза в год.
        </p>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-navy-soft" /> 1-я оценка
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-gold" /> рост ко 2-й
          </span>
          {editable ? (
            <div className="flex rounded-full border border-white/10 p-0.5" role="group" aria-label="Какую оценку ставим">
              {([1, 2] as Round[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRound(r)}
                  aria-pressed={round === r}
                  className={`rounded-full px-3 py-1 transition ${round === r ? "bg-burgundy-deep text-navy" : "hover:text-navy"}`}
                >
                  {r}-я оценка
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-4 hidden grid-cols-[minmax(0,2.2fr)_120px_210px_110px_minmax(0,1.6fr)] gap-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted lg:grid">
        <span>Навык</span>
        <span>Статус</span>
        <span>Самооценка 1–5</span>
        <span>Ментор</span>
        <span>Доказательство</span>
      </div>

      <div className="mt-2 space-y-4">
        {groups.map((g) => (
          <div key={g.name}>
            <p className="mb-1.5 px-3 text-sm font-semibold text-gold">{g.name}</p>
            <ul className="space-y-1.5">
              {g.items.map((s) => {
                const mentorShown = s.mentor2 ?? s.mentor1 ?? null;
                return (
                  <li
                    key={s.id}
                    className="grid grid-cols-1 gap-2 rounded-xl bg-field px-3 py-2.5 text-sm lg:grid-cols-[minmax(0,2.2fr)_120px_210px_110px_minmax(0,1.6fr)] lg:items-center lg:gap-3"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="text-navy">{s.name}</span>
                      {s.program ? (
                        <span className="rounded border border-gold/50 px-1 text-[10px] font-semibold text-gold" title="Навык программы TODAY Scholars">
                          TS
                        </span>
                      ) : null}
                      {editable && mode === "admin" && g.name === OTHER_SKILL_GROUP ? (
                        <button
                          type="button"
                          onClick={() => onChange?.(skills.filter((x) => x.id !== s.id))}
                          aria-label={`Удалить навык ${s.name}`}
                          className="ml-auto px-1 text-muted hover:text-burgundy"
                        >
                          ×
                        </button>
                      ) : null}
                    </span>
                    <span>
                      {editable ? (
                        <button
                          type="button"
                          onClick={() => patch(s.id, { status: NEXT[s.status] })}
                          title="Нажмите, чтобы поменять статус"
                          className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_TONE[s.status]}`}
                        >
                          {s.status}
                        </button>
                      ) : (
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_TONE[s.status]}`}>{s.status}</span>
                      )}
                    </span>
                    <Dots
                      first={s.self1}
                      second={s.self2}
                      label={`Самооценка «${s.name}», ${round}-я`}
                      onPick={
                        editable && mode === "student"
                          ? (v) => patch(s.id, { [selfKey]: s[selfKey] === v ? null : v } as Partial<Skill>)
                          : undefined
                      }
                    />
                    <span className="flex items-center gap-2">
                      {editable && mode === "admin" ? (
                        <select
                          value={s[mentorKey] ?? ""}
                          onChange={(e) =>
                            patch(s.id, { [mentorKey]: e.target.value === "" ? null : Number(e.target.value) } as Partial<Skill>)
                          }
                          aria-label={`Оценка ментора «${s.name}», ${round}-я`}
                          className="rounded-lg border border-white/10 bg-surface px-2 py-1 text-sm text-navy"
                        >
                          <option value="">—</option>
                          {[1, 2, 3, 4, 5].map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold text-navy">
                          {mentorShown ?? "—"}
                          <span className="font-normal text-muted"> / 5</span>
                        </span>
                      )}
                    </span>
                    {editable ? (
                      <input
                        defaultValue={s.proof ?? ""}
                        onBlur={(e) => {
                          if ((s.proof ?? "") !== e.target.value.trim()) patch(s.id, { proof: e.target.value.trim() });
                        }}
                        placeholder="эссе, проект, возможность…"
                        aria-label={`Доказательство «${s.name}»`}
                        className="min-w-0 rounded-lg border border-white/10 bg-surface px-2 py-1 text-xs text-navy placeholder:text-muted/70"
                      />
                    ) : (
                      <span className="truncate text-xs text-muted" title={s.proof}>
                        {s.proof || "—"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {editable && mode === "admin" ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addSkill()}
            placeholder="Свой навык ученику"
            aria-label="Свой навык ученику"
            className="rounded-full border border-white/10 bg-field px-3 py-1.5 text-sm text-navy outline-none focus:border-gold/60"
          />
          <button type="button" onClick={addSkill} className="rounded-full border border-gold/50 px-3 py-1.5 text-xs text-gold hover:bg-gold/10">
            Добавить
          </button>
        </div>
      ) : null}
      {editable && mode === "student" ? (
        <p className="mt-3 text-xs text-muted">Нажмите на кружок, чтобы поставить себе оценку ({round}-я оценка). Статус меняется по нажатию.</p>
      ) : null}
    </div>
  );
}
