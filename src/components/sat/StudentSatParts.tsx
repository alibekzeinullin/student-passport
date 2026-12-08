"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { fmtDay, type LessonRow } from "@/lib/lessons";
import type { CommentRow } from "@/lib/results";
import { linkParts, type Achievement, type MyMark } from "@/lib/sat-student";

/** Общие блоки SAT-кабинета ученика: на главной — с лимитом, на отдельных страницах — полностью. */

export const HW_LABEL = {
  done: "сделано",
  partial: "частично",
  none: "не сделано",
} as const;

export function Linkified({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((p, i) =>
        p.href ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="break-all text-gold underline underline-offset-2">
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** Заголовок карточки со ссылкой «все →». */
export function CardHead({ title, href, more }: { title: string; href?: string; more?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <h3 className="text-base font-semibold text-navy">{title}</h3>
      {href && more ? (
        <Link href={href} className="shrink-0 text-sm text-gold hover:underline">
          {more} →
        </Link>
      ) : null}
    </div>
  );
}

function hwTone(hw: MyMark["homework"] | null | undefined): string {
  return hw === "done" ? "text-emerald-600" : hw === "partial" ? "text-gold" : hw === "none" ? "text-burgundy" : "text-muted";
}

/** Домашки: первая — к следующему занятию (выделена), остальные — со статусом проверки. */
export function HomeworkList({
  lessons,
  marks,
  limit,
  clamp = false,
}: {
  lessons: LessonRow[];
  marks: MyMark[];
  /** сколько показать (на главной — 3) */
  limit?: number;
  /** обрезать длинный текст (на главной) */
  clamp?: boolean;
}) {
  // «Без ДЗ» показываем только как самое свежее («к следующему занятию домашки нет»), в истории — не нужно
  const list = lessons.filter((l, i) => !l.no_homework || i === 0);
  const shown = limit ? list.slice(0, limit) : list;
  const markOf = (id: string) => marks.find((m) => m.lesson_id === id)?.homework ?? null;
  if (!shown.length) {
    return <p className="mt-3 text-sm text-muted">Домашних заданий пока нет — учитель задаёт их на занятии.</p>;
  }
  return (
    <ul className="mt-3 space-y-2">
      {shown.map((l, i) => {
        const hw = markOf(l.id);
        const first = i === 0;
        return (
          <li key={l.id} className={first ? "rounded-2xl border border-gold/40 bg-gold/[0.07] px-3.5 py-2.5" : "border-t border-navy/10 pt-2"}>
            <p className="flex items-center justify-between gap-2 text-xs">
              <span className={first ? "font-semibold uppercase tracking-[0.08em] text-gold" : "text-muted"}>
                {first ? "К следующему занятию" : fmtDay(l.lesson_date)}
              </span>
              <span className={hwTone(hw)}>{l.no_homework ? "" : hw ? HW_LABEL[hw] : first ? "" : "ещё не проверено"}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {first ? `задано ${fmtDay(l.lesson_date)}` : ""}
              {l.title ? `${first ? " · " : ""}${l.title}` : ""}
              {l.topic ? ` · ${l.topic}` : ""}
            </p>
            <p className={`mt-1 whitespace-pre-wrap text-sm leading-relaxed text-navy ${clamp ? (first ? "line-clamp-3" : "line-clamp-1") : ""}`}>
              {l.no_homework ? "Домашнего задания нет." : <Linkified text={l.homework ?? ""} />}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** Комментарии учителя для семьи. */
export function CommentsList({ comments, limit, clamp = false }: { comments: CommentRow[]; limit?: number; clamp?: boolean }) {
  const shown = limit ? comments.slice(0, limit) : comments;
  if (!shown.length) return <p className="mt-3 text-sm text-muted">Пока нет комментариев.</p>;
  return (
    <ul className="mt-3 space-y-2.5">
      {shown.map((c, i) => (
        <li key={c.id} className={i ? "border-t border-navy/10 pt-2.5" : ""}>
          <p className={`whitespace-pre-wrap text-sm leading-relaxed text-navy ${clamp ? (i ? "line-clamp-2" : "line-clamp-3") : ""}`}>
            {c.body}
          </p>
          <p className="mt-1 text-xs text-muted">
            {c.author_name} · {new Date(c.created_at).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}
          </p>
        </li>
      ))}
    </ul>
  );
}

const GROUP_LABELS: Record<Achievement["group"], string> = {
  streak: "Серии",
  mocks: "Моки",
  practice: "Практисы",
  month: "Месяц",
};

function AchievementRow({ a }: { a: Achievement }) {
  return (
    <li
      title={a.hint}
      className={`flex items-center gap-3 rounded-2xl border px-3 py-2 ${a.earned ? "border-gold/40 bg-gold/[0.08]" : "border-navy/10 opacity-60"}`}
    >
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg ${a.earned ? "bg-gold/20" : "bg-navy/5 grayscale"}`} aria-hidden>
        {a.icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-navy">{a.title}</span>
        <span className="block text-xs text-muted">
          {a.earned ? "получено" : a.progress ? `${Math.min(a.progress.value, a.progress.goal)} / ${a.progress.goal}` : a.hint}
        </span>
        <span className="sr-only">{a.earned ? "получено" : "ещё не получено"}</span>
      </span>
    </li>
  );
}

/** Все награды по группам — для отдельной страницы. */
export function AchievementsGrid({ list }: { list: Achievement[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {(Object.keys(GROUP_LABELS) as Achievement["group"][]).map((g) => (
        <div key={g}>
          <p className="text-xs uppercase tracking-[0.12em] text-muted">{GROUP_LABELS[g]}</p>
          <ul className="mt-2 space-y-2">
            {list
              .filter((a) => a.group === g)
              .map((a) => (
                <AchievementRow key={a.id} a={a} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** На главной: несколько полученных и ближайшая следующая. */
export function AchievementsCompact({ list, earnedLimit = 4 }: { list: Achievement[]; earnedLimit?: number }) {
  if (!list.length) return null;
  const earned = list.filter((a) => a.earned);
  // ближайшая — с наибольшей долей прогресса
  const next = list
    .filter((a) => !a.earned && a.progress && a.progress.goal > 0)
    .sort((x, y) => (y.progress as { value: number; goal: number }).value / (y.progress as { goal: number }).goal - (x.progress as { value: number; goal: number }).value / (x.progress as { goal: number }).goal)[0];
  return (
    <section className="sp-glass rounded-3xl border px-5 py-4" aria-label="Achievements">
      <CardHead title="Achievements" href="/dashboard/achievements" more={`Все ${earned.length} из ${list.length}`} />
      {earned.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {earned.slice(-earnedLimit).reverse().map((a) => (
            <li key={a.id} title={a.hint} className="flex items-center gap-2 rounded-2xl border border-gold/40 bg-gold/[0.08] px-3 py-1.5">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-gold/20 text-sm" aria-hidden>
                {a.icon}
              </span>
              <span className="text-sm font-semibold text-navy">{a.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">Первые награды — за серию посещений, практисы и моки.</p>
      )}
      {next && next.progress ? (
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed border-navy/20 px-3 py-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-navy/5 text-base" aria-hidden>
            {next.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-navy">
              Следующая: <span className="font-semibold">{next.title}</span>
            </span>
            <span className="block text-xs text-muted">
              {Math.min(next.progress.value, next.progress.goal)} / {next.progress.goal}
            </span>
            <span className="mt-1 block h-1.5 rounded-full bg-navy/10">
              <span className="block h-1.5 rounded-full bg-gold" style={{ width: `${Math.min(100, Math.round((100 * next.progress.value) / next.progress.goal))}%` }} />
            </span>
          </span>
        </div>
      ) : null}
    </section>
  );
}

/** Каркас отдельной страницы SAT ученика («все домашки», «все комментарии» и т.д.). */
export function SatSubPageShell({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`sp-rise mx-auto min-w-0 space-y-5 px-4 py-6 sm:px-6 sm:py-8 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
      <Link href="/dashboard" className="text-sm text-muted hover:text-navy">
        ← В кабинет
      </Link>
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
        <h2 className="mt-1 text-3xl font-light tracking-tight text-navy">{title}</h2>
      </div>
      {children}
    </div>
  );
}
