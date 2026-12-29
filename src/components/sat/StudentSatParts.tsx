"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { SAT_COLORS } from "@/lib/sat-colors";
import { fmtDay, lessonSubject, type LessonRow } from "@/lib/lessons";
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

/** Короткое название ссылки для кнопки: Google Classroom, Google Slides… или адрес сайта. */
function linkLabel(href: string): string {
  try {
    const u = new URL(href);
    const h = u.hostname.replace(/^www\./, "");
    if (h === "classroom.google.com") return "Google Classroom";
    if (h === "docs.google.com") {
      if (u.pathname.startsWith("/presentation")) return "Google Slides";
      if (u.pathname.startsWith("/spreadsheets")) return "Google Sheets";
      if (u.pathname.startsWith("/forms")) return "Google Forms";
      return "Google Docs";
    }
    if (h === "drive.google.com") return "Google Drive";
    if (h === "forms.gle") return "Google Forms";
    if (h === "youtube.com" || h === "youtu.be" || h === "m.youtube.com") return "YouTube";
    if (h === "todayscholars.app") return "Сайт TODAY Scholars";
    return h;
  } catch {
    return "Ссылка";
  }
}

/**
 * Текст домашки: ссылки — короткими кнопками «Google Classroom ↗» вместо длинного адреса.
 * Подпись перед ссылкой вида «Google Classroom: https://…» становится названием кнопки.
 */
/** Текст из Google Docs / Classroom приходит с HTML-сущностями (&nbsp; и т.п.) — показываем обычным текстом */
export function decodeEntities(text: string): string {
  return text
    .replace(/&(nbsp|ndsp|nbps);?/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function HomeworkText({ text }: { text: string }) {
  const parts = linkParts(decodeEntities(text));
  const out: ReactNode[] = [];
  parts.forEach((p, i) => {
    if (!p.href) {
      const nextIsLink = Boolean(parts[i + 1]?.href);
      // «Подпись: » прямо перед ссылкой уходит в кнопку
      const m = nextIsLink ? p.text.match(/(^|\n)([^\n:]{2,40}):\s*$/) : null;
      const shown = m ? p.text.slice(0, p.text.length - m[0].length + m[1].length) : p.text;
      if (shown) out.push(<span key={i}>{shown}</span>);
      return;
    }
    const prev = parts[i - 1];
    const caption = !prev?.href ? prev?.text.match(/(^|\n)([^\n:]{2,40}):\s*$/)?.[2]?.trim() : undefined;
    out.push(
      <a
        key={i}
        href={p.href}
        target="_blank"
        rel="noopener noreferrer"
        title={p.href}
        className="mx-0.5 inline-flex items-center gap-1 rounded-full border border-gold/50 bg-gold/10 px-2.5 py-0.5 align-baseline text-xs font-semibold text-gold hover:bg-gold/20"
      >
        {caption || linkLabel(p.href)} <span aria-hidden>↗</span>
      </a>,
    );
  });
  return <>{out}</>;
}

/** Предмет домашки (по названию/теме занятия) и его цвет — как в расписании. */
function hwSubject(l: LessonRow): { key: "verbal" | "math" | "other"; label: string; color: string } {
  const s = lessonSubject(`${l.title ?? ""} ${l.topic ?? ""}`);
  if (s === "math") return { key: "math", label: "Math", color: SAT_COLORS.math };
  if (s === "verbal") return { key: "verbal", label: "Verbal", color: SAT_COLORS.verbal };
  return { key: "other", label: l.title || "Занятие", color: SAT_COLORS.lesson };
}

/** Последняя домашка по каждому предмету — «к следующему занятию». */
function currentIds(lessons: LessonRow[]): Set<string> {
  const ids = new Set<string>();
  const seen = new Set<string>();
  for (const l of lessons) {
    const k = hwSubject(l).key;
    if (seen.has(k)) continue;
    seen.add(k);
    ids.add(l.id);
  }
  return ids;
}

/** Текст одной строкой для карточки: без ссылок и их подписей («Google Classroom: https://…»); если остались только ссылки — их названия. */
function plainHomework(text: string): string {
  const parts = linkParts(decodeEntities(text));
  const labels = parts.filter((p) => p.href).map((p) => linkLabel(p.href as string));
  const words = parts
    .map((p, i) => (p.href ? " " : parts[i + 1]?.href ? p.text.replace(/(^|\n)[^\n:]{2,40}:\s*$/, "$1") : p.text))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return words || labels.map((l) => `${l} ↗`).join(" · ");
}

/** Карточка на главной — как «Ближайшие занятия»: короткие строки, всё целиком — на странице «Домашка». */
/** Название домашки для превью: первая непустая строка, без ссылок и HTML-сущностей */
export function homeworkTitle(text: string): string {
  // первая строка, где есть сам текст (а не только «Google Classroom: ссылка»)
  const first = decodeEntities(text)
    .split("\n")
    .map((x) => x.trim())
    .find((x) => x.replace(/https?:\/\/\S+/gi, "").replace(/[^\n:]{2,40}:\s*$/, "").trim().length > 2);
  return plainHomework(first ?? text);
}

export function HomeworkPreview({ lessons, marks, limit = 3, titleOnly = false }: { lessons: LessonRow[]; marks: MyMark[]; limit?: number; titleOnly?: boolean }) {
  const current = currentIds(lessons);
  const list = lessons.filter((l) => !l.no_homework || current.has(l.id)).slice(0, limit);
  const markOf = (id: string) => marks.find((m) => m.lesson_id === id)?.homework ?? null;
  if (!list.length) return <p className="mt-3 text-sm text-muted">Домашних заданий пока нет — учитель задаёт их на занятии.</p>;
  return (
    <ul className="mt-3 space-y-2">
      {list.map((l) => {
        const sub = hwSubject(l);
        const hw = markOf(l.id);
        const now = current.has(l.id);
        return (
          <li key={l.id}>
            <Link
              href="/dashboard/homework"
              className="flex items-center gap-3 rounded-xl border-l-4 bg-white/70 px-3 py-2 transition hover:bg-white"
              style={{ borderLeftColor: sub.color }}
            >
              <span className="w-20 shrink-0 text-xs text-muted">
                <span className="block font-semibold" style={{ color: sub.color }}>
                  {sub.label}
                </span>
                {fmtDay(l.lesson_date)}
              </span>
              <span className="min-w-0 flex-1 text-sm text-navy">
                <span className={`line-clamp-3 break-words sm:line-clamp-1 ${now ? "font-medium" : ""}`}>{l.no_homework ? "Домашнего задания нет" : titleOnly ? homeworkTitle(l.homework ?? "") : plainHomework(l.homework ?? "")}</span>
                <span className={`block truncate text-xs ${now ? "text-gold" : hwTone(hw)}`}>
                  {now ? "к следующему занятию" : l.no_homework ? "" : hw ? HW_LABEL[hw] : "ещё не проверено"}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Страница «Домашка»: всё целиком, цвет по предмету, ссылки — кнопками. */
export function HomeworkList({ lessons, marks }: { lessons: LessonRow[]; marks: MyMark[] }) {
  const current = currentIds(lessons);
  const list = lessons.filter((l) => !l.no_homework || current.has(l.id));
  const markOf = (id: string) => marks.find((m) => m.lesson_id === id)?.homework ?? null;
  if (!list.length) {
    return <p className="mt-3 text-sm text-muted">Домашних заданий пока нет — учитель задаёт их на занятии.</p>;
  }
  return (
    <ul className="space-y-2">
      {list.map((l) => {
        const hw = markOf(l.id);
        const now = current.has(l.id);
        const sub = hwSubject(l);
        return (
          <li key={l.id} className="rounded-xl border-l-4 bg-white/70 px-3.5 py-2.5" style={{ borderLeftColor: sub.color }}>
            <p className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                <span className="rounded-full px-2 py-0.5 font-semibold text-white" style={{ background: sub.color }}>
                  {sub.label}
                </span>
                <span className="ml-2 text-muted">
                  {fmtDay(l.lesson_date)}
                  {l.topic ? ` · ${l.topic}` : ""}
                </span>
              </span>
              <span className={now ? "font-semibold text-gold" : hwTone(hw)}>
                {now ? "к следующему занятию" : l.no_homework ? "" : hw ? HW_LABEL[hw] : "ещё не проверено"}
              </span>
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-navy">
              {l.no_homework ? "Домашнего задания нет." : <HomeworkText text={l.homework ?? ""} />}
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
        {/* на телефоне нет наведения — за что награда, пишем сразу */}
        {a.earned || a.progress ? <span className="block text-xs text-muted sm:hidden">{a.hint}</span> : null}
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
/** Подстраницы кабинета SAT — той же ширины, что и сам кабинет (wide оставлен для совместимости) */
export function SatSubPageShell({ title, children }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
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
