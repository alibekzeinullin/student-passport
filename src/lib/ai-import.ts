"use client";

import { createClient } from "@/lib/supabase/client";
import type { ImportQuestion, ImportResult, ImportSection } from "@/lib/test-import";
import type { TopicRow } from "@/lib/results";
import { MAMMOTH_STYLE_MAP, richTextFromHtml } from "@/lib/rich";

/**
 * Загрузка теста через ИИ: любой файл (PDF, Word, картинки) → черновик теста в формате импорта.
 * 1) файлы кладём во временное хранилище; 2) ИИ находит модули; 3) по 10 вопросов за запрос;
 * 4) собираем ImportResult с предупреждениями; 5) удаляем файлы. Дальше — обычная проверка и «Создать тест».
 */

type FileRef = { path: string; type: "pdf" | "text" | "image"; mime?: string };

interface OutlineModule {
  title: string;
  section: "verbal" | "math";
  minutes: number;
  calculator: boolean;
  first_question: number;
  last_question: number;
  page_from: number;
  page_to: number;
}
interface Outline {
  title: string;
  modules: OutlineModule[];
  answer_key: "full" | "partial" | "none";
  answer_key_pages: number[];
  notes: string[];
}
interface AiQuestion {
  number: number;
  kind: "choice" | "input";
  passage: string;
  stem: string;
  options: string[];
  answer: string;
  answer_from_key: boolean;
  topic: string;
  has_figure: boolean;
  figure_note: string;
  unsure: string;
}

const CHUNK = 10;
const PARALLEL = 2;

async function api<T>(body: unknown): Promise<T> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/sat/ai-import", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string; retryAfter?: number };
    if (res.ok) return json;
    // лимит запросов / перегрузка / обрыв — подождать и повторить (до 4 раз)
    const retry = res.status === 429 || res.status === 503 || res.status === 504 || json.error === "ai_truncated" || json.error === "ai_no_answer";
    const fatal = json.error === "ai_key" || json.error === "ai_not_configured" || json.error === "ai_billing";
    if (retry && !fatal && attempt < 4) {
      await new Promise((r) => setTimeout(r, Math.min(90, json.retryAfter ?? 15 * (attempt + 1)) * 1000));
      continue;
    }
    throw new Error(json.message ?? (res.status === 504 ? "ИИ не успел ответить. Попробуйте ещё раз." : `Ошибка ${res.status}`));
  }
}

async function prepare(file: File): Promise<{ blob: Blob; type: FileRef["type"]; ext: string; mime?: string }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") return { blob: file, type: "pdf", ext: "pdf" };
  if (name.endsWith(".docx")) {
    const mammoth = (await import("mammoth")).default;
    // HTML, а не голый текст: так ИИ видит подчёркнутые/жирные слова (<u>, <b>, <i>)
    const { value: html } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, { styleMap: MAMMOTH_STYLE_MAP, ignoreEmptyParagraphs: true });
    const value = richTextFromHtml(html);
    return { blob: new Blob([value], { type: "text/plain" }), type: "text", ext: "txt" };
  }
  if (name.endsWith(".txt")) return { blob: file, type: "text", ext: "txt" };
  if (file.type.startsWith("image/")) return { blob: file, type: "image", ext: file.type.split("/")[1] || "png", mime: file.type };
  throw new Error(`«${file.name}»: нужен PDF, Word (.docx) или картинка`);
}

export async function aiImport(
  files: File[],
  opts: { kind: string; topics: TopicRow[]; onProgress: (text: string) => void },
): Promise<ImportResult> {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("Нужен вход");

  const refs: FileRef[] = [];
  try {
    opts.onProgress("Загружаю файлы…");
    const stamp = Date.now();
    for (const [i, f] of files.entries()) {
      const p = await prepare(f);
      const path = `${uid}/${stamp}-${i}.${p.ext}`;
      const { error } = await supabase.storage.from("ai-imports").upload(path, p.blob, { contentType: p.blob.type || undefined, upsert: true });
      if (error) throw new Error(/bucket/i.test(error.message) ? "Хранилище для ИИ не создано — нужна миграция migration-ai-import.sql" : `Не удалось загрузить «${f.name}»: ${error.message}`);
      refs.push({ path, type: p.type, mime: p.mime });
    }

    opts.onProgress("ИИ читает файл и ищет модули…");
    const outline = await api<Outline>({ action: "outline", files: refs, kind: opts.kind });
    const modules = mergeSplitModules((outline.modules ?? []).filter((m) => m.last_question >= m.first_question));
    if (!modules.length) throw new Error("ИИ не нашёл в файле вопросов. Проверьте, что это тест, и что страницы читаются.");

    const topicNames = {
      verbal: opts.topics.filter((t) => t.section === "verbal").map((t) => t.name),
      math: opts.topics.filter((t) => t.section === "math").map((t) => t.name),
    };
    const jobs = modules.flatMap((m, mi) => {
      const list: { mi: number; from: number; to: number }[] = [];
      for (let a = m.first_question; a <= m.last_question; a += CHUNK) list.push({ mi, from: a, to: Math.min(m.last_question, a + CHUNK - 1) });
      return list;
    });
    const total = modules.reduce((s, m) => s + (m.last_question - m.first_question + 1), 0);
    const got: AiQuestion[][] = modules.map(() => []);
    let done = 0;
    opts.onProgress(`ИИ разбирает вопросы: 0 из ${total}…`);
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const j = jobs[next++];
        const m = modules[j.mi];
        const res = await api<{ questions: AiQuestion[] }>({
          action: "chunk",
          files: refs,
          kind: opts.kind,
          module: { title: m.title, section: m.section, page_from: m.page_from || null, page_to: m.page_to || null },
          from: j.from,
          to: j.to,
          keyPages: outline.answer_key_pages ?? [],
          topics: topicNames,
        });
        got[j.mi].push(...(res.questions ?? []).filter((q) => q.number >= j.from && q.number <= j.to));
        done += j.to - j.from + 1;
        opts.onProgress(`ИИ разбирает вопросы: ${Math.min(done, total)} из ${total}…`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));

    return assemble(outline, modules, got, files.map((f) => f.name).join(", "));
  } finally {
    if (refs.length) void api({ action: "cleanup", files: refs }).catch(() => undefined);
  }
}

/**
 * ИИ иногда режет один сплошной список вопросов на куски («questions 1–10», «11–20»).
 * Настоящие модули SAT нумеруются заново, поэтому соседние куски одного предмета, где нумерация
 * продолжается (11 после 10), склеиваем в один модуль; время складываем.
 */
export function mergeSplitModules(list: OutlineModule[]): OutlineModule[] {
  const out: OutlineModule[] = [];
  for (const m of list) {
    const prev = out[out.length - 1];
    if (prev && prev.section === m.section && m.first_question === prev.last_question + 1) {
      const pages = [prev.page_from, prev.page_to, m.page_from, m.page_to].filter((x) => x > 0);
      out[out.length - 1] = {
        ...prev,
        title: prev.title.replace(/[\s,·—–-]*(questions?|вопросы?|q\.?)\s*\d+\s*[–—-]\s*\d+\s*$/i, "").trim() || prev.title,
        minutes: Math.min(240, (prev.minutes || 0) + (m.minutes || 0)),
        calculator: prev.calculator || m.calculator,
        last_question: m.last_question,
        page_from: pages.length ? Math.min(...pages) : 0,
        page_to: pages.length ? Math.max(...pages) : 0,
      };
    } else out.push({ ...m });
  }
  return out;
}

function assemble(outline: Outline, modules: OutlineModule[], got: AiQuestion[][], fallbackTitle: string): ImportResult {
  const warnings: string[] = [...(outline.notes ?? []).map((n) => `ИИ: ${n}`)];
  const aiAnswers: { module: string; nums: number[] }[] = [];
  const sections: ImportSection[] = modules.map((m, mi) => {
    const byNum = new Map<number, AiQuestion>();
    for (const q of got[mi]) if (!byNum.has(q.number)) byNum.set(q.number, q);
    const short = m.title.replace(/\s+/g, " ").trim();
    const questions: ImportQuestion[] = [];
    for (let n = m.first_question; n <= m.last_question; n++) {
      const q = byNum.get(n);
      if (!q) {
        warnings.push(`${short}: вопрос ${n} ИИ не нашёл — добавьте вручную`);
        continue;
      }
      const choice = q.kind === "choice" && q.options.filter((o) => o.trim()).length >= 2;
      const answer = choice ? (q.answer.trim().match(/[A-F]/i)?.[0] ?? "").toUpperCase() : q.answer.trim();
      if (!answer) warnings.push(`${short}, вопрос ${n}: нет ответа — укажите в редакторе`);
      else if (!q.answer_from_key) {
        const g = aiAnswers.find((x) => x.module === short) ?? (aiAnswers.push({ module: short, nums: [] }), aiAnswers[aiAnswers.length - 1]);
        g.nums.push(n);
      }
      if (q.has_figure) warnings.push(`${short}, вопрос ${n}: нужна картинка${q.figure_note ? ` (${q.figure_note})` : ""} — прикрепите в редакторе`);
      if (q.unsure?.trim()) warnings.push(`${short}, вопрос ${n}: ${q.unsure.trim()}`);
      questions.push({
        kind: choice ? "choice" : "input",
        passage: q.passage?.trim() ?? "",
        stem: q.stem?.trim() ?? "",
        image: "",
        options: choice ? q.options.map((o) => o.replace(/^\s*[A-F][).]\s*/, "").trim()) : [],
        answer,
        topic: q.topic?.trim() ?? "",
        points: 1,
      });
    }
    return {
      title: m.title,
      section: m.section === "math" ? "math" : "verbal",
      minutes: m.minutes > 0 ? m.minutes : m.section === "math" ? 35 : 32,
      calculator: m.section === "math" ? m.calculator !== false : false,
      questions,
    };
  });
  const aiCount = aiAnswers.reduce((s, g) => s + g.nums.length, 0);
  if (aiCount) {
    warnings.unshift(
      `Ответ определил ИИ, а не ключ (${aiCount}) — обязательно проверьте: ${aiAnswers.map((g) => `${g.module}: вопросы ${g.nums.join(", ")}`).join("; ")}`,
    );
  }
  return { title: outline.title?.trim() || fallbackTitle.replace(/\.(pdf|docx|png|jpe?g|webp)$/i, ""), sections, warnings };
}
