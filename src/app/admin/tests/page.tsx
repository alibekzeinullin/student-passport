"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useDraft } from "@/lib/draft";
import { useRouter } from "next/navigation";
import { RequireAuth } from "@/components/RequireAuth";
import { canOpenGroups } from "@/lib/staff";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { MathText } from "@/components/tests/MathText";
import { loadResults, type TopicRow } from "@/lib/results";
import { htmlToBlocks, parseTestBlocks, textToBlocks, type ImportResult } from "@/lib/test-import";
import { aiImport } from "@/lib/ai-import";
import { MAMMOTH_STYLE_MAP } from "@/lib/rich";
import {
  compressImage,
  createEmptyTest,
  createTestFromImport,
  loadTests,
  loadTestsOverview,
  matchTopic,
  TEST_KIND_COLORS,
  TEST_KIND_LABELS,
  updateTest,
  type AssignmentRow,
  type SectionRow,
  type TestKind,
  type TestRow,
  type TestsOverview,
} from "@/lib/tests";

type ListFilter = "all" | "verbal" | "math" | "waiting" | "draft";

function fmtShort(iso: string): string {
  return new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

export default function TestsPage() {
  const router = useRouter();
  const [data, setData] = useState<{ tests: TestRow[]; sections: SectionRow[]; counts: Map<string, number>; assignments: AssignmentRow[] } | null>(null);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [overview, setOverview] = useState<TestsOverview | null>(null);
  const [filter, setFilter] = useState<ListFilter>("all");
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // разобранный файл и набранное остаются, если уйти на другую страницу и вернуться
  const [parsed, setParsed] = useDraft<ImportResult | null>("newtest:parsed", null);
  const [pasteOpen, setPasteOpen] = useDraft("newtest:paste-open", false);
  // загрузка через ИИ: что сейчас делается
  const [aiStep, setAiStep] = useState("");
  const [paste, setPaste] = useDraft("newtest:paste", "");
  const [kind, setKind] = useDraft<TestKind>("newtest:kind", "full_mock");
  const [note, setNote] = useDraft("newtest:note", "");
  // практис: одна или две секции (накопительная + текущая тема) и раздел
  const [pSections, setPSections] = useDraft<1 | 2>("newtest:sections", 2);
  const [pSubject, setPSubject] = useDraft<"verbal" | "math">("newtest:subject", "verbal");

  const load = useCallback(async () => {
    try {
      const [d, r, o] = await Promise.all([loadTests(), loadResults().catch(() => null), loadTestsOverview().catch(() => null)]);
      setData(d);
      setOverview(o);
      setLoadedAt(Date.now());
      setTopics(r?.topics ?? []);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const readWord = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const mammoth = (await import("mammoth")).default;
      const buf = await file.arrayBuffer();
      const { value: html } = await mammoth.convertToHtml(
        { arrayBuffer: buf },
        {
          styleMap: MAMMOTH_STYLE_MAP,
          convertImage: mammoth.images.imgElement(async (image) => {
            const b64 = await image.read("base64");
            return { src: await compressImage(`data:${image.contentType};base64,${b64}`) };
          }),
        },
      );
      const result = parseTestBlocks(htmlToBlocks(html), file.name.replace(/\.docx$/i, ""));
      setParsed(result);
    } catch (err) {
      setError(`Не удалось прочитать файл: ${(err as Error).message}. Нужен .docx (Word 2007 и новее).`);
    } finally {
      setBusy(false);
    }
  };

  const readAi = async (files: File[]) => {
    setBusy(true);
    setError("");
    setAiStep("Готовлю файлы…");
    try {
      setParsed(await aiImport(files, { kind, topics, onProgress: setAiStep }));
    } catch (err) {
      setError(`ИИ не смог разобрать файл: ${(err as Error).message}`);
    } finally {
      setAiStep("");
      setBusy(false);
    }
  };

  const create = async () => {
    if (!parsed) return;
    setBusy(true);
    setError("");
    try {
      const id = await createTestFromImport(parsed, topics);
      await updateTest(id, { kind, teacher_note: note.trim() });
      setParsed(null);
      setNote("");
      setPaste("");
      setPasteOpen(false);
      router.push(`/admin/tests/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const totalQ = parsed?.sections.reduce((s, x) => s + x.questions.length, 0) ?? 0;
  const unmatched = parsed
    ? Array.from(new Set(parsed.sections.flatMap((s) => s.questions.map((q) => q.topic && matchTopic(q.topic, s.section, topics).topic_label)).filter(Boolean) as string[]))
    : [];

  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
            <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Тесты на сайте</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Загрузите тест любым файлом через ИИ или из Word по шаблону — сайт сам разложит модули и вопросы. Проверьте ответы, темы и баллы, затем опубликуйте для групп. После теста — отчёт по темам.
            </p>
          </div>
          <a href="/sat-test-template.docx" download className="text-sm text-gold underline">
            Скачать шаблон Word
          </a>
        </div>

        {error ? <div className="rounded-2xl border border-burgundy/30 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</div> : null}

        <section className="sp-glass grid gap-3 rounded-3xl border px-5 py-4 sm:grid-cols-[14rem_1fr] sm:px-6" aria-label="Новый тест">
          <div>
            <Label htmlFor="new-kind">Тип нового теста</Label>
            <Select id="new-kind" value={kind} onChange={(e) => setKind(e.target.value as TestKind)}>
              {(Object.keys(TEST_KIND_LABELS) as TestKind[]).map((k) => (
                <option key={k} value={k}>
                  {TEST_KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="new-note">Заметка для учителей (ученики не видят)</Label>
            <Input id="new-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Откуда тест: Bluebook Practice 4, сайт …" />
          </div>
          {kind === "practice" ? (
            <div className="flex flex-wrap items-end gap-3 sm:col-span-2">
              <div>
                <Label htmlFor="new-psections">Секций в практисе</Label>
                <Select id="new-psections" value={String(pSections)} onChange={(e) => setPSections(e.target.value === "1" ? 1 : 2)} className="!w-72">
                  <option value="2">2 — накопительная + текущая тема</option>
                  <option value="1">1 — одна тема</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="new-psubject">Раздел</Label>
                <Select id="new-psubject" value={pSubject} onChange={(e) => setPSubject(e.target.value as "verbal" | "math")} className="!w-40">
                  <option value="verbal">Verbal</option>
                  <option value="math">Math</option>
                </Select>
              </div>
              <p className="max-w-md text-xs text-muted">
                Для «+ Пустой тест». У каждой секции свой результат в «Практисах». Из Word: каждая секция — отдельный модуль «# …» в файле.
              </p>
            </div>
          ) : null}
          <p className="text-xs text-muted sm:col-span-2">
            Full mock — полный пробный SAT, баллы сами попадают в «Результаты → Mock Tests». Partial mock — часть экзамена, баллы — в «Partial Mock Tests». Practice — практис: результат сам
            попадает в «Практисы» (у практиса из двух секций — отдельно по каждой). Перерешивания нет — в результатах первая попытка.
          </p>
        </section>

        {!parsed ? (
          <section className="sp-glass flex flex-wrap items-center gap-3 rounded-3xl border px-5 py-5 sm:px-6">
            <div className="w-full rounded-2xl border border-gold/40 bg-gold/[0.06] px-4 py-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className={`inline-flex cursor-pointer items-center rounded-full bg-gold px-5 py-2.5 text-sm font-semibold text-gold-ink ${busy ? "opacity-60" : "hover:opacity-90"}`}>
                  {aiStep ? "ИИ работает…" : "✨ Загрузить любой файл через ИИ"}
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.docx,.txt,image/png,image/jpeg,image/webp,application/pdf"
                    className="sr-only"
                    aria-label="Файлы теста для ИИ"
                    disabled={busy}
                    onChange={(e) => {
                      const list = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (list.length) void readAi(list);
                    }}
                  />
                </label>
                <p className="max-w-xl text-xs text-muted">
                  PDF, Word или скриншоты (можно несколько сразу) — в любом виде, шаблон не нужен. ИИ разложит модули, вопросы, варианты, ответы и темы по типу «{TEST_KIND_LABELS[kind]}». Потом
                  проверьте черновик: ответы, которые ИИ решил сам, и вопросы с картинками будут отмечены.
                </p>
              </div>
              {aiStep ? (
                <p className="mt-3 text-sm text-navy" role="status">
                  {aiStep} <span className="text-muted">Большой мок — несколько минут, страницу не закрывайте.</span>
                </p>
              ) : null}
            </div>
            <label className={`inline-flex cursor-pointer items-center rounded-full border border-white/15 px-5 py-2.5 text-sm text-navy ${busy ? "opacity-60" : "hover:border-gold/60"}`}>
              {busy && !aiStep ? "Читаю файл…" : "Загрузить из Word по шаблону"}
              <input
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only"
                aria-label="Файл Word по шаблону"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void readWord(f);
                }}
              />
            </label>
            <Button type="button" variant="secondary" onClick={() => setPasteOpen((v) => !v)}>
              Вставить текстом
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                const title = window.prompt("Название теста", kind === "practice" ? "Practice" : "Mock");
                if (!title) return;
                try {
                  router.push(`/admin/tests/${await createEmptyTest(title, kind, note, { sections: pSections, subject: pSubject })}`);
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            >
              + Пустой тест
            </Button>
            {pasteOpen ? (
              <div className="w-full space-y-2">
                <Textarea value={paste} onChange={(e) => setPaste(e.target.value)} className="min-h-48 font-mono text-xs" placeholder={"Mock 1\n# Math — Модуль 1 | Math | 35 мин | калькулятор\n1. What is 25% of 80?\nA) 10\nB) 20\nC) 25\nD) 40\nОтвет: B\nТема: Percentages\nБаллы: 1"} />
                <Button type="button" disabled={!paste.trim()} onClick={() => setParsed(parseTestBlocks(textToBlocks(paste), "Тест"))}>
                  Разобрать
                </Button>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="sp-glass space-y-4 rounded-3xl border border-gold/40 px-5 py-5 sm:px-6" aria-label="Проверка импорта">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-64 flex-1">
                <Label htmlFor="imp-title">Название теста</Label>
                <Input id="imp-title" value={parsed.title} onChange={(e) => setParsed({ ...parsed, title: e.target.value })} />
              </div>
              <p className="text-sm text-muted">
                Модулей: <span className="text-navy">{parsed.sections.length}</span> · вопросов: <span className="text-navy">{totalQ}</span> · баллов:{" "}
                <span className="text-navy">{parsed.sections.reduce((s, x) => s + x.questions.reduce((a, q) => a + q.points, 0), 0)}</span>
              </p>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {parsed.sections.map((s, i) => (
                <li key={i} className="rounded-2xl border border-white/10 px-4 py-3 text-sm">
                  <p className="text-navy">{s.title}</p>
                  <p className="text-xs text-muted">
                    {s.section === "math" ? "Math" : "Verbal"} · {s.minutes} мин{s.calculator ? " · калькулятор" : ""} · вопросов: {s.questions.length} (
                    {s.questions.filter((q) => q.kind === "input").length} с вводом ответа, картинок: {s.questions.filter((q) => q.image).length})
                  </p>
                </li>
              ))}
            </ul>
            {parsed.warnings.length ? (
              <div className="rounded-2xl border border-gold/40 bg-gold/[0.07] px-4 py-3 text-sm">
                <p className="font-semibold text-navy">Проверьте ({parsed.warnings.length}) — можно исправить после создания:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-navy">
                  {parsed.warnings.slice(0, 20).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
                {parsed.warnings.length > 20 ? <p className="mt-1 text-xs text-muted">… и ещё {parsed.warnings.length - 20}</p> : null}
              </div>
            ) : (
              <p className="text-sm text-emerald-300">Ошибок не нашлось ✓</p>
            )}
            {unmatched.length ? (
              <p className="text-xs text-muted">
                Темы не из списка SAT (останутся подписью, в отчёте будут отдельно): {unmatched.join(", ")}
              </p>
            ) : null}
            {parsed.sections[0]?.questions[0] ? (
              <div className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm">
                <p className="text-xs text-muted">Первый вопрос — как увидит ученик:</p>
                {parsed.sections[0].questions[0].passage ? <MathText text={parsed.sections[0].questions[0].passage} className="mt-1 block text-muted" /> : null}
                <MathText text={parsed.sections[0].questions[0].stem} className="mt-1 block text-navy" />
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy || !totalQ} onClick={() => void create()}>
                {busy ? "Создаю…" : "Создать тест и открыть редактор"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setParsed(null)}>
                Отмена
              </Button>
            </div>
          </section>
        )}

        {data ? (
          data.tests.length ? (
            (() => {
              const now = loadedAt;
              const info = data.tests.map((t) => {
                const secs = data.sections.filter((s) => s.test_id === t.id);
                const subjects = [...new Set(secs.map((s) => s.section))];
                const pubs = data.assignments
                  .filter((a) => a.test_id === t.id)
                  .map((a) => {
                    const total = overview?.roster.get(a.group_id)?.size ?? 0;
                    const doneSet = overview?.done.get(a.id);
                    // сдавшие из нынешнего состава группы (ушедшие не считаются)
                    const done = doneSet ? [...doneSet].filter((id) => !total || overview?.roster.get(a.group_id)?.has(id)).length : 0;
                    return { a, name: overview?.groupName.get(a.group_id) ?? "группа", total, done, future: new Date(a.opens_at).getTime() > now };
                  })
                  .sort((x, y) => x.name.localeCompare(y.name));
                const waiting = pubs.some((p) => !p.future && p.total > 0 && p.done < p.total);
                return { t, secs, subjects, pubs, waiting };
              });
              const shown = info.filter(
                (x) =>
                  filter === "all" ||
                  (filter === "draft" && !x.pubs.length) ||
                  (filter === "waiting" && x.waiting) ||
                  ((filter === "verbal" || filter === "math") && x.subjects.includes(filter)),
              );
              const chips: [ListFilter, string, number][] = [
                ["all", "Все", info.length],
                ["waiting", "Не все сдали", info.filter((x) => x.waiting).length],
                ["verbal", "Verbal", info.filter((x) => x.subjects.includes("verbal")).length],
                ["math", "Math", info.filter((x) => x.subjects.includes("math")).length],
                ["draft", "Не опубликованы", info.filter((x) => !x.pubs.length).length],
              ];
              return (
                <>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Фильтр тестов">
                    {chips.map(([k, label, n]) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={filter === k}
                        onClick={() => setFilter(k)}
                        className={`rounded-full border px-3.5 py-1.5 text-sm ${filter === k ? "border-gold bg-gold text-gold-ink" : "border-navy/15 text-navy hover:border-gold/60"}`}
                      >
                        {label} <span className="opacity-70">{n}</span>
                      </button>
                    ))}
                  </div>
                  <ul className="space-y-2">
                    {shown.map(({ t, subjects, pubs }) => (
                      <li key={t.id}>
                        <Link href={`/admin/tests/${t.id}`} className="sp-glass flex flex-wrap items-center gap-x-4 gap-y-3 rounded-3xl border px-5 py-4 hover:border-gold/50">
                          <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-white" style={{ background: TEST_KIND_COLORS[t.kind] ?? "#64748b" }}>
                            {TEST_KIND_LABELS[t.kind] ?? t.kind}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-lg text-navy">{t.title}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                              {subjects.length ? (
                                <span className="font-semibold">
                                  {subjects.map((s) => (
                                    <span key={s} style={{ color: s === "math" ? "#2a9d8f" : "#4f6bd8" }} className="mr-1">
                                      {s === "math" ? "Math" : "Verbal"}
                                    </span>
                                  ))}
                                </span>
                              ) : null}
                              <span>вопросов: {data.counts.get(t.id) ?? 0}</span>
                              <span>· загрузил(а): {(t.created_by && overview?.staffName.get(t.created_by)) || "—"}, {fmtShort(t.created_at)}</span>
                            </span>
                            {t.teacher_note ? <span className="block truncate text-xs italic text-muted">для учителей: {t.teacher_note}</span> : null}
                          </span>
                          <span className="flex flex-wrap justify-end gap-1.5">
                            {pubs.length ? (
                              pubs.map((p) => {
                                const all = p.total > 0 && p.done >= p.total;
                                const cls = p.future
                                  ? "border border-navy/15 text-muted"
                                  : all
                                    ? "bg-emerald-500/15 text-emerald-700"
                                    : p.done
                                      ? "bg-amber-400/20 text-amber-800"
                                      : "bg-navy/[0.06] text-navy";
                                return (
                                  <span
                                    key={p.a.id}
                                    className={`rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${cls}`}
                                    title={p.future ? `Откроется ${fmtShort(p.a.opens_at)}` : `Сдали ${p.done} из ${p.total} учеников группы`}
                                  >
                                    {p.name} {p.future ? `· с ${fmtShort(p.a.opens_at)}` : `${p.done}/${p.total || "?"}`}
                                    {all ? " ✓" : ""}
                                  </span>
                                );
                              })
                            ) : (
                              <span className="rounded-full border border-navy/15 px-3 py-1 text-xs text-muted">не опубликован</span>
                            )}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {!shown.length ? <p className="text-sm text-muted">Таких тестов нет.</p> : null}
                  </ul>
                </>
              );
            })()
          ) : (
            <p className="text-sm text-muted">Тестов пока нет. Скачайте шаблон, заполните его и загрузите.</p>
          )
        ) : !error ? (
          <p className="text-muted">Загрузка…</p>
        ) : null}
      </div>
    </RequireAuth>
  );
}
