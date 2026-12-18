import { PDFDocument } from "pdf-lib";
import { errorResponse, getCaller, HttpError } from "@/lib/supabase/admin";
import { callTool, type ClaudeTool, type ContentBlock } from "@/lib/ai/claude";

export const dynamic = "force-dynamic";
// большой кусок теста ИИ разбирает до пары минут
export const maxDuration = 300;

const SAT_ROLES = ["head", "sat_teacher", "sat_senior_teacher", "sat_curator"];
const BUCKET = "ai-imports";

interface FileRef {
  path: string;
  type: "pdf" | "text" | "image";
  mime?: string;
}

interface Body {
  action: "outline" | "chunk" | "cleanup";
  files: FileRef[];
  kind?: string;
  module?: { title: string; section: "verbal" | "math"; page_from?: number | null; page_to?: number | null };
  from?: number;
  to?: number;
  /** страницы PDF с ключом ответов, если он отдельно от вопросов */
  keyPages?: number[];
  topics?: { verbal: string[]; math: string[] };
}

const KIND_HINT: Record<string, string> = {
  full_mock: "a full digital SAT practice test (usually Reading and Writing modules 1–2 and Math modules 1–2)",
  partial_mock: "part of a digital SAT practice test (one or more modules)",
  practice: "a short SAT practice set (one or two sections, often on one topic; a section may be 'cumulative' and another 'current topic')",
};

const COMMON = `You convert SAT test materials (PDF scans, Word text, screenshots from Bluebook) into structured data for a school's online testing site.
Copy the wording exactly as in the source: do not paraphrase, translate, shorten or "improve" anything. Only repair broken line breaks and hyphenation from PDF extraction.
Math: write every formula, fraction, exponent, root and symbol as LaTeX inside $...$ (for example $\\frac{3}{4}$, $x^{2}+1$, $\\sqrt{5}$, $\\pi$). Plain numbers do not need $.
Formatting: wrap underlined text in <u>...</u>, bold in <b>...</b>, italic in <i>...</i> exactly where the source has it. Underline matters on the SAT (questions refer to "the underlined sentence/portion"), so never drop it. Use no other tags.
Ignore directions, reference sheets, headers, footers, page numbers and anything that is not a question.`

const OUTLINE_TOOL: ClaudeTool = {
  name: "test_outline",
  description: "Structure of the test: its modules (sections) in order.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "Test title from the file, e.g. 'Bluebook Practice Test 4'. Empty if none." },
      modules: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "e.g. 'Reading and Writing — Module 1', 'Math — Module 2', 'Section 1 — cumulative'" },
            section: { type: "string", enum: ["verbal", "math"] },
            minutes: { type: "integer", description: "Time limit; if not stated: 32 for Reading and Writing, 35 for Math" },
            calculator: { type: "boolean", description: "true for digital SAT Math" },
            first_question: { type: "integer", description: "Number of the first question in this module, as printed" },
            last_question: { type: "integer", description: "Number of the last question in this module, as printed" },
            page_from: { type: "integer", description: "First PDF page (1-based) with questions of this module; 0 if not a PDF" },
            page_to: { type: "integer", description: "Last PDF page (1-based) of this module including its answer key pages if the key is per module; 0 if not a PDF" },
          },
          required: ["title", "section", "minutes", "calculator", "first_question", "last_question", "page_from", "page_to"],
        },
      },
      answer_key: { type: "string", enum: ["full", "partial", "none"], description: "Is there an answer key (or marked correct answers) in the files?" },
      answer_key_pages: { type: "array", items: { type: "integer" }, description: "PDF pages (1-based) of the answer key / explanations, if it is separate from the questions" },
      notes: { type: "array", items: { type: "string" }, description: "Short notes in Russian for the teacher about problems with the file (unreadable pages, missing pages, etc.)" },
    },
    required: ["title", "modules", "answer_key", "answer_key_pages", "notes"],
  },
};

const QUESTIONS_TOOL: ClaudeTool = {
  name: "test_questions",
  description: "Questions of one module, in order.",
  input_schema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            number: { type: "integer", description: "Question number as printed" },
            kind: { type: "string", enum: ["choice", "input"], description: "choice = multiple choice A–D; input = student-produced response (grid-in)" },
            passage: { type: "string", description: "Reading and Writing: the passage / text / notes / poem for this question (exactly as printed). Empty for Math unless there is a shared text. Keep text formatting: wrap underlined words in <u>…</u>, bold in <b>…</b>, italic in <i>…</i> (SAT often underlines a word or sentence the question refers to — never drop that underline)." },
            stem: { type: "string", description: "The question itself, e.g. 'Which choice completes the text with the most logical and precise word or phrase?'. For Math — the full problem. Keep text formatting: wrap underlined words in <u>…</u>, bold in <b>…</b>, italic in <i>…</i> (SAT often underlines a word or sentence the question refers to — never drop that underline)." },
            options: { type: "array", items: { type: "string" }, description: "For choice: exactly the option texts in order A, B, C, D, WITHOUT the 'A)' prefixes. Empty for input. Keep <u>/<b>/<i> formatting as in the file." },
            answer: { type: "string", description: "choice: one letter A–D. input: every accepted form separated by '; ' (e.g. '3/4; 0.75; .75')." },
            answer_from_key: { type: "boolean", description: "true if the answer was taken from an answer key / marking in the files; false if you solved it yourself" },
            topic: { type: "string", description: "SAT topic: pick from the provided list when it fits, otherwise a short English name" },
            has_figure: { type: "boolean", description: "true if the question needs a graph, diagram, image or table that is not fully represented in the text" },
            figure_note: { type: "string", description: "If has_figure: what the figure is, in Russian (e.g. 'график параболы', 'таблица данных'). Otherwise empty." },
            unsure: { type: "string", description: "In Russian: anything you are not sure about (unreadable text, ambiguous answer). Empty if all is clear." },
          },
          required: ["number", "kind", "passage", "stem", "options", "answer", "answer_from_key", "topic", "has_figure", "figure_note", "unsure"],
        },
      },
    },
    required: ["questions"],
  },
};

async function loadBlocks(caller: { admin: import("@supabase/supabase-js").SupabaseClient; userId: string }, files: FileRef[], pages?: { from: number; to: number; extra: number[] }) {
  if (!files.length || files.length > 30) throw new HttpError(400, "bad_files", "Нужен хотя бы один файл (не больше 30)");
  const blocks: ContentBlock[] = [];
  for (const f of files) {
    if (!f.path.startsWith(`${caller.userId}/`)) throw new HttpError(403, "forbidden", "Чужой файл");
    const { data, error } = await caller.admin.storage.from(BUCKET).download(f.path);
    if (error || !data) throw new HttpError(404, "no_file", "Файл не найден — загрузите его ещё раз");
    let buf: Uint8Array = new Uint8Array(await data.arrayBuffer());
    if (f.type === "pdf") {
      if (pages && pages.from > 0) buf = await subsetPdf(buf, pages);
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(buf).toString("base64") } });
    } else if (f.type === "text") {
      blocks.push({ type: "document", source: { type: "text", media_type: "text/plain", data: new TextDecoder().decode(buf) } });
    } else {
      const mime = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(f.mime ?? "") ? (f.mime as string) : "image/png";
      blocks.push({ type: "image", source: { type: "base64", media_type: mime, data: Buffer.from(buf).toString("base64") } });
    }
  }
  // файлы одинаковые для всех кусков модуля — кешируем, чтобы платить за них один раз
  blocks[blocks.length - 1].cache_control = { type: "ephemeral" };
  return blocks;
}

/** Только нужные страницы PDF (модуль + страницы с ключом ответов). Без дат в метаданных — чтобы кеш ИИ совпадал. */
async function subsetPdf(buf: Uint8Array, pages: { from: number; to: number; extra: number[] }): Promise<Uint8Array> {
  const src = await PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false });
  const total = src.getPageCount();
  const want = new Set<number>();
  for (let p = Math.max(1, pages.from); p <= Math.min(total, pages.to); p++) want.add(p - 1);
  for (const p of pages.extra) if (p >= 1 && p <= total) want.add(p - 1);
  if (!want.size || want.size === total) return buf;
  const out = await PDFDocument.create({ updateMetadata: false });
  const copied = await out.copyPages(src, Array.from(want).sort((a, b) => a - b));
  copied.forEach((p) => out.addPage(p));
  return await out.save();
}

export async function POST(request: Request) {
  try {
    const caller = await getCaller(request);
    const allowed = caller.active && (caller.profileRole === "admin" || caller.roles.some((r) => SAT_ROLES.includes(r)));
    if (!allowed) throw new HttpError(403, "forbidden", "Только для сотрудников SAT");
    const body = (await request.json()) as Body;
    const files = Array.isArray(body.files) ? body.files : [];

    if (body.action === "cleanup") {
      const own = files.map((f) => f.path).filter((p) => p.startsWith(`${caller.userId}/`));
      if (own.length) await caller.admin.storage.from(BUCKET).remove(own);
      return Response.json({ ok: true });
    }

    const kindHint = KIND_HINT[body.kind ?? ""] ?? KIND_HINT.full_mock;

    if (body.action === "outline") {
      const content = await loadBlocks(caller, files);
      content.push({
        type: "text",
        text: `These files contain ${kindHint}. Find its modules (sections) in order. Use question numbers exactly as printed (numbering often restarts in each module). If the file has no module headings, treat all questions as one module and decide Reading and Writing vs Math from the content. Never split one continuous list of questions into parts by yourself: a new module starts only at a module/section heading in the file or where the numbering restarts.`,
      });
      const out = await callTool<Record<string, unknown>>({ system: COMMON, content, tool: OUTLINE_TOOL, maxTokens: 4000 });
      return Response.json(out);
    }

    if (body.action === "chunk") {
      const m = body.module;
      const from = Number(body.from);
      const to = Number(body.to);
      if (!m || !Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 30) throw new HttpError(400, "bad_chunk", "Неверный кусок теста");
      const keyPages = Array.isArray(body.keyPages) ? body.keyPages.map(Number).filter(Number.isFinite) : [];
      const content = await loadBlocks(
        caller,
        files,
        m.page_from && m.page_to ? { from: m.page_from, to: m.page_to, extra: keyPages } : undefined,
      );
      const topicList = (m.section === "math" ? body.topics?.math : body.topics?.verbal) ?? [];
      content.push({
        type: "text",
        text: [
          `These files contain ${kindHint}.`,
          m.page_from && m.page_to ? `You are given only the pages of the module "${m.title}" (and answer key pages, if any).` : `Work only on the module "${m.title}".`,
          `Extract questions ${from} to ${to} of the module "${m.title}" (${m.section === "math" ? "Math" : "Reading and Writing"}), as numbered in the file. Return every one of them, in order, nothing else.`,
          `Answers: take them from the answer key or markings in the files when present (answer_from_key = true). If there is no key for a question, solve it carefully yourself and set answer_from_key = false.`,
          topicList.length ? `Topics for this section — use one of these names exactly when it fits: ${topicList.join("; ")}.` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      });
      const out = await callTool<{ questions: unknown[] }>({ system: COMMON, content, tool: QUESTIONS_TOOL, maxTokens: 24000 });
      return Response.json(out);
    }

    throw new HttpError(400, "bad_action", "Неизвестное действие");
  } catch (err) {
    return errorResponse(err);
  }
}
