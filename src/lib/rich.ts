/**
 * Простая разметка текста вопросов: <u>подчёркнуто</u>, <b>жирно</b>, <i>курсив</i>, формулы $…$ и $$…$$.
 * Никакого HTML не вставляем: теги разбираются здесь и рисуются как React-элементы.
 * Позиции (start/end) — в исходной строке: это нужно выделению маркером у ученика.
 */
export type Fmt = { u: boolean; b: boolean; i: boolean };
export type Seg =
  | { kind: "text"; start: number; end: number; fmt: Fmt }
  | { kind: "math"; start: number; end: number; tex: string; display: boolean; fmt: Fmt }
  | { kind: "tag"; start: number; end: number };

const RE = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|<(\/?)([ubi])>/g;

export function parseRich(text: string): Seg[] {
  const out: Seg[] = [];
  const fmt: Fmt = { u: false, b: false, i: false };
  let last = 0;
  for (const m of text.matchAll(RE)) {
    const at = m.index!;
    if (at > last) out.push({ kind: "text", start: last, end: at, fmt: { ...fmt } });
    if (m[4]) {
      fmt[m[4] as keyof Fmt] = !m[3];
      out.push({ kind: "tag", start: at, end: at + m[0].length });
    } else {
      out.push({ kind: "math", start: at, end: at + m[0].length, tex: m[1] ?? m[2], display: Boolean(m[1]), fmt: { ...fmt } });
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", start: last, end: text.length, fmt: { ...fmt } });
  return out;
}

export function fmtClass(f: Fmt): string {
  return [f.u ? "underline decoration-1 underline-offset-[3px]" : "", f.b ? "font-semibold" : "", f.i ? "italic" : ""].filter(Boolean).join(" ");
}

/** Текст без тегов — для коротких подписей и поиска */
export function stripRich(text: string): string {
  return text.replace(/<\/?[ubi]>/g, "");
}

/** Обернуть выделенный кусок textarea тегом (или снять, если он уже обёрнут). */
export function wrapSelection(value: string, start: number, end: number, tag: "u" | "b" | "i"): { value: string; start: number; end: number } {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const sel = value.slice(start, end);
  if (sel.startsWith(open) && sel.endsWith(close)) {
    const inner = sel.slice(open.length, sel.length - close.length);
    return { value: value.slice(0, start) + inner + value.slice(end), start, end: start + inner.length };
  }
  if (value.slice(start - open.length, start) === open && value.slice(end, end + close.length) === close) {
    return { value: value.slice(0, start - open.length) + sel + value.slice(end + close.length), start: start - open.length, end: end - open.length };
  }
  return { value: value.slice(0, start) + open + sel + close + value.slice(end), start: start + open.length, end: end + open.length };
}

/**
 * Текст HTML-элемента (из Word через mammoth) с сохранением выбранной разметки: <u>, <b>, <i>.
 * Только в браузере.
 */
export function richTextOf(el: Node, keep: Tag[] = ["u", "b", "i"]): string {
  const map: Record<string, Tag> = { u: "u", ins: "u", b: "b", strong: "b", i: "i", em: "i" };
  let out = "";
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      out += n.textContent ?? "";
      return;
    }
    if (n.nodeType !== 1) return;
    const tag = (n as Element).tagName.toLowerCase();
    if (tag === "br") {
      out += "\n";
      return;
    }
    const t = map[tag];
    const wrap = t && keep.includes(t) && ((n as Element).textContent ?? "").trim() !== "";
    if (wrap) out += `<${t}>`;
    n.childNodes.forEach(walk);
    if (wrap) out += `</${t}>`;
    if (tag === "p" || /^h[1-6]$/.test(tag) || tag === "li" || tag === "tr") out += "\n";
  };
  walk(el);
  return out;
}

type Tag = "u" | "b" | "i";

/** Word → текст для ИИ: абзацы с переносами строк, подчёркивание/жирный/курсив тегами. */
export function richTextFromHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  return richTextOf(doc.body.firstElementChild as Element).replace(/\n{3,}/g, "\n\n").trim();
}

/** mammoth по умолчанию не переносит подчёркивание — включаем */
export const MAMMOTH_STYLE_MAP = ["u => u"];
