"use client";

import { useRef } from "react";
import { Input, Textarea } from "@/components/ui/Field";
import { wrapSelection } from "@/lib/rich";

type Tag = "u" | "b" | "i";
const BUTTONS: { tag: Tag; label: string; title: string; cls: string }[] = [
  { tag: "u", label: "U", title: "Подчеркнуть (Ctrl/⌘+U)", cls: "underline underline-offset-2" },
  { tag: "b", label: "B", title: "Жирный (Ctrl/⌘+B)", cls: "font-bold" },
  { tag: "i", label: "I", title: "Курсив (Ctrl/⌘+I)", cls: "italic" },
];

/**
 * Поле с маленькой панелью: выделите слова и нажмите U / B / I — текст обернётся в <u>…</u>, <b>…</b>, <i>…</i>.
 * Ученик видит уже подчёркнутый/жирный текст. Горячие клавиши: Ctrl/⌘ + U, B, I.
 */
export function RichField({
  value,
  onChange,
  disabled,
  multiline = true,
  className,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  multiline?: boolean;
  className?: string;
  "aria-label": string;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const apply = (tag: Tag) => {
    const el = ref.current;
    if (!el || disabled) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end <= start) return;
    const next = wrapSelection(value, start, end, tag);
    onChange(next.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    const tag = k === "u" || k === "г" ? "u" : k === "b" || k === "и" ? "b" : k === "i" || k === "ш" ? "i" : null;
    if (!tag) return;
    e.preventDefault();
    apply(tag);
  };
  const common = {
    ref,
    value,
    disabled,
    onKeyDown,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => onChange(e.target.value),
    ...rest,
  };
  const toolbar = !disabled ? (
    <div className={`flex gap-1 ${multiline ? "mb-1" : "shrink-0"}`} role="toolbar" aria-label={`Форматирование: ${rest["aria-label"]}`}>
      {BUTTONS.map((b) => (
        <button
          key={b.tag}
          type="button"
          title={b.title}
          aria-label={`${b.title.split(" (")[0]}: ${rest["aria-label"]}`}
          // mousedown, чтобы не терять выделение в поле
          onMouseDown={(e) => {
            e.preventDefault();
            apply(b.tag);
          }}
          className={`h-7 w-7 rounded-md border border-navy/15 text-sm text-navy hover:border-gold hover:bg-gold/10 ${b.cls}`}
        >
          {b.label}
        </button>
      ))}
    </div>
  ) : null;
  if (!multiline) {
    // вариант ответа: поле, справа маленькие кнопки
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Input {...common} className={`min-w-0 flex-1 ${className ?? ""}`} />
        {toolbar}
      </div>
    );
  }
  return (
    <div>
      {toolbar}
      <Textarea {...common} className={className} />
    </div>
  );
}
