"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Field";
import { MaterialsShell } from "@/components/materials/MaterialTabs";
import { FileViewer } from "@/components/materials/FileViewer";
import { useAuth } from "@/context/AuthContext";
import { canManageSat, canOpenGroups } from "@/lib/staff";
import { useDraft } from "@/lib/draft";
import { aiImport } from "@/lib/ai-import";
import { createHomeworkTest, loadHomeworkTests, type HwTestRow } from "@/lib/hw-site";
import { loadResults, type TopicRow } from "@/lib/results";
import { SAT_COLORS } from "@/lib/sat-colors";
import {
  addBaseLessons,
  createBase,
  deleteBase,
  deleteBaseLesson,
  deleteMaterialFile,
  downloadMaterial,
  FILE_ACCEPT,
  FILE_LABEL,
  fmtSize,
  loadBaseLessons,
  loadBases,
  parseFolder,
  renameBase,
  reorderBaseLessons,
  SUBJECT_LABEL,
  updateBaseLesson,
  uploadMaterial,
  type BaseFile,
  type BaseLesson,
  type FileKind,
  type FolderLesson,
  type MaterialBase,
  type Subject,
} from "@/lib/materials";

const outline = "min-h-11 rounded-full border border-navy/15 px-4 text-sm text-navy hover:border-gold disabled:opacity-50";

/** Чего не хватает уроку — одной строкой в списке */
function lessonState(l: BaseLesson): { text: string; ok: boolean } {
  const has = (k: FileKind) => l.files.some((f) => f.kind === k);
  const miss = [
    has("slides") ? "" : "презентации",
    has("task") ? "" : "задания",
    l.homework_test_id ? (l.homework_ready ? "" : "проверки домашки") : "домашки",
  ].filter(Boolean);
  return miss.length ? { text: `нет ${miss.join(", ")}`, ok: false } : { text: "всё готово", ok: true };
}

export default function MaterialBasePage() {
  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <MaterialsShell active="/admin/materials/base">
        <BaseEditor />
      </MaterialsShell>
    </RequireAuth>
  );
}

function BaseEditor() {
  const { user } = useAuth();
  const [bases, setBases] = useState<MaterialBase[] | null>(null);
  const [baseId, setBaseId] = useDraft<string>("mat:base", "");
  const [lessons, setLessons] = useState<BaseLesson[] | null>(null);
  const [lessonId, setLessonId] = useDraft<string>("mat:lesson", "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [folder, setFolder] = useState<{ lessons: FolderLesson[]; skipped: string[] } | null>(null);
  const [progress, setProgress] = useState("");

  const base = bases?.find((b) => b.id === baseId) ?? bases?.[0] ?? null;
  const lesson = lessons?.find((l) => l.id === lessonId) ?? lessons?.[0] ?? null;

  const loadAll = useCallback(async () => {
    try {
      setBases(await loadBases());
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(loadAll);
  }, [loadAll]);

  const currentBase = base?.id;
  const reload = useCallback(async () => {
    if (!currentBase) return setLessons(null);
    try {
      setLessons(await loadBaseLessons(currentBase));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [currentBase]);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  const run = async (fn: () => Promise<void>, done = "") => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(done);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      await reload();
      setBusy(false);
      setProgress("");
    }
  };

  const uploadFolder = (list: FolderLesson[]) =>
    run(async () => {
      if (!base) return;
      const ids = await addBaseLessons(base.id, list.map((l) => l.topic), (lessons?.at(-1)?.position ?? 0) + 1);
      setFolder(null);
      const total = list.reduce((s, l) => s + l.files.length, 0);
      const failed: string[] = [];
      let n = 0;
      for (const [i, l] of list.entries()) {
        for (const f of l.files) {
          n += 1;
          setProgress(`Загружаю файл ${n} из ${total}: ${f.file.name}`);
          try {
            await uploadMaterial({ id: ids[i], base_id: base.id }, f.kind, f.file);
          } catch (err) {
            failed.push((err as Error).message);
          }
        }
      }
      if (failed.length) throw new Error(`Уроки добавлены, но не загрузились файлы (${failed.length}): ${failed.slice(0, 5).join("; ")}`);
    }, `Добавлено уроков: ${list.length}`);

  if (!bases) return error ? <Alert text={error} /> : <p className="text-muted">Загрузка…</p>;

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-muted">Уроки хранятся здесь один раз, без дат и групп. Загрузите материалы сюда, а потом выдавайте любому потоку во вкладке «Уроки групп».</p>
      {error ? <Alert text={error} /> : null}
      {notice ? <p className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold" role="status">{notice}</p> : null}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Базы уроков">
        {bases.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={b.id === base?.id}
            onClick={() => {
              setBaseId(b.id);
              setLessons(null);
              setFolder(null);
            }}
            className={`min-h-11 rounded-full border px-4 text-sm ${b.id === base?.id ? "font-semibold text-white" : "text-navy"}`}
            style={b.id === base?.id ? { background: SAT_COLORS[b.subject], borderColor: SAT_COLORS[b.subject] } : { borderColor: `${SAT_COLORS[b.subject]}66` }}
          >
            {b.name}
          </button>
        ))}
        <button type="button" onClick={() => setAdding((v) => !v)} className="min-h-11 rounded-full border border-dashed border-gold px-4 text-sm font-semibold text-gold">
          + База
        </button>
      </div>
      {adding || !bases.length ? (
        <NewBase
          first={!bases.length}
          onCreate={(name, subject) =>
            run(async () => {
              const id = await createBase(name, subject);
              await loadAll();
              setBaseId(id);
              setAdding(false);
            }, `База «${name}» создана`)
          }
        />
      ) : null}

      {base ? (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(280px,360px)_1fr]">
          <aside className="sp-glass min-w-0 rounded-3xl border px-4 py-4" aria-label="Список уроков">
            {lessons === null ? <p className="text-sm text-muted">Загрузка…</p> : null}
            {lessons?.length === 0 ? <p className="text-sm text-muted">Уроков пока нет. Добавьте первый или загрузите папку.</p> : null}
            <ol className="max-h-[70vh] space-y-1 overflow-y-auto">
              {lessons?.map((l, i) => {
                const st = lessonState(l);
                const on = l.id === lesson?.id;
                return (
                  <li key={l.id}>
                    <button type="button" aria-pressed={on} onClick={() => setLessonId(l.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${on ? "bg-gold/15" : "hover:bg-navy/5"}`}>
                      <span className="w-7 shrink-0 text-sm tabular-nums text-muted">{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-semibold text-navy">{l.topic || "Без темы"}</span>
                        <span className={`block text-xs ${st.ok ? "text-emerald-700" : "text-muted"}`}>{st.text}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="mt-3 grid gap-2">
              <button
                type="button"
                disabled={busy || !lessons}
                className={outline}
                onClick={() =>
                  void run(async () => {
                    const [id] = await addBaseLessons(base.id, [""], (lessons?.at(-1)?.position ?? 0) + 1);
                    setLessonId(id);
                  })
                }
              >
                + Урок
              </button>
              <label className={`flex cursor-pointer items-center justify-center ${outline} ${busy ? "pointer-events-none opacity-50" : ""}`}>
                Загрузить папку с уроками
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  aria-label="Папка с уроками"
                  disabled={busy || !lessons}
                  {...({ webkitdirectory: "" } as Record<string, string>)}
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (files.length) setFolder(parseFolder(files));
                  }}
                />
              </label>
              <p className="text-xs text-muted">В папке — по подпапке на урок: «1. Transitions», «2. Boundaries»… Файлы — PDF или картинки.</p>
            </div>
          </aside>

          <div className="min-w-0 space-y-5">
            {progress ? <p className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-navy" role="status">{progress}</p> : null}
            {folder ? <FolderPreview data={folder} busy={busy} onCancel={() => setFolder(null)} onSave={(l) => void uploadFolder(l)} /> : null}
            {lesson && lessons ? (
              <LessonEditor key={lesson.id} lesson={lesson} no={lessons.indexOf(lesson) + 1} total={lessons.length} subject={base.subject} busy={busy} run={run} onMove={(d) => {
                const i = lessons.indexOf(lesson);
                const next = [...lessons];
                [next[i], next[i + d]] = [next[i + d], next[i]];
                void run(() => reorderBaseLessons(base.id, next));
              }} />
            ) : null}
            <BaseSettings
              key={base.id}
              base={base}
              canDelete={canManageSat(user) || base.created_by === user?.id}
              onRename={(name) => run(async () => { await renameBase(base.id, name); await loadAll(); }, "Название сохранено")}
              onDelete={() => run(async () => { await deleteBase(base.id); setBaseId(""); setLessons(null); await loadAll(); }, `База «${base.name}» удалена`)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Alert({ text }: { text: string }) {
  return <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy" role="alert">{text}</p>;
}

function NewBase({ first, onCreate }: { first: boolean; onCreate: (name: string, subject: Subject) => void }) {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState<Subject>("verbal");
  return (
    <section className="sp-glass max-w-2xl space-y-3 rounded-3xl border px-5 py-5" aria-label="Новая база">
      <h3 className="text-lg text-navy">{first ? "Создайте первую базу" : "Новая база"}</h3>
      <p className="text-sm text-muted">Одна база — один предмет. Если у двух учителей разные материалы, создайте каждому свою.</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <div>
          <Label htmlFor="mb-name">Название</Label>
          <Input id="mb-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Verbal — 24 недели" />
        </div>
        <div>
          <Label htmlFor="mb-subject">Предмет</Label>
          <Select id="mb-subject" value={subject} onChange={(e) => setSubject(e.target.value as Subject)}>
            <option value="verbal">Verbal</option>
            <option value="math">Math</option>
          </Select>
        </div>
        <Button type="button" disabled={!name.trim()} onClick={() => onCreate(name.trim(), subject)}>
          Создать
        </Button>
      </div>
    </section>
  );
}

function BaseSettings({ base, canDelete, onRename, onDelete }: { base: MaterialBase; canDelete: boolean; onRename: (n: string) => void; onDelete: () => void }) {
  const [name, setName] = useState(base.name);
  return (
    <details className="text-sm text-muted">
      <summary className="cursor-pointer hover:text-navy">Название и удаление базы</summary>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Input aria-label="Название базы" value={name} onChange={(e) => setName(e.target.value)} className="!w-72" />
        <button type="button" disabled={!name.trim() || name.trim() === base.name} onClick={() => onRename(name)} className={outline}>
          Сохранить
        </button>
        {canDelete ? (
          <button
            type="button"
            className="text-burgundy hover:underline"
            onClick={() => {
              if (window.confirm(`Удалить базу «${base.name}» со всеми уроками и файлами? У групп, которым она выдана, материалы тоже пропадут. Результаты домашек останутся.`)) onDelete();
            }}
          >
            удалить базу
          </button>
        ) : null}
      </div>
    </details>
  );
}

function FolderPreview({ data, busy, onCancel, onSave }: { data: { lessons: FolderLesson[]; skipped: string[] }; busy: boolean; onCancel: () => void; onSave: (l: FolderLesson[]) => void }) {
  const [list, setList] = useState(data.lessons);
  const patch = (i: number, p: Partial<FolderLesson>) => setList(list.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <section className="sp-glass space-y-4 rounded-3xl border border-gold/50 px-5 py-5" aria-label="Проверьте папку">
      <div>
        <h3 className="text-lg text-navy">Проверьте, что нашлось: уроков {list.length}</h3>
        <p className="text-sm text-muted">Тему и вид файла можно поправить. Уроки добавятся в конец базы в этом порядке.</p>
      </div>
      {data.skipped.length ? (
        <div className="rounded-2xl border border-burgundy/30 bg-burgundy/[0.06] px-4 py-3 text-sm text-burgundy">
          <p className="font-semibold">Не загрузим: {data.skipped.length}</p>
          <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
            {data.skipped.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <ol className="max-h-[60vh] space-y-3 overflow-y-auto">
        {list.map((l, i) => (
          <li key={i} className="rounded-2xl border border-navy/10 bg-white px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="w-6 shrink-0 text-sm text-muted">{i + 1}</span>
              <Input aria-label={`Тема урока ${i + 1}`} value={l.topic} onChange={(e) => patch(i, { topic: e.target.value })} />
              <button type="button" onClick={() => setList(list.filter((_, k) => k !== i))} className="shrink-0 text-xs text-burgundy hover:underline">
                убрать
              </button>
            </div>
            <ul className="mt-2 space-y-1 pl-9">
              {l.files.map((f, j) => (
                <li key={j} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-navy">
                  <Select aria-label={`Вид файла ${f.file.name}`} value={f.kind} onChange={(e) => patch(i, { files: l.files.map((x, k) => (k === j ? { ...x, kind: e.target.value as FileKind } : x)) })} className="!w-48">
                    {(Object.keys(FILE_LABEL) as FileKind[]).map((k) => (
                      <option key={k} value={k}>
                        {FILE_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                  <span className="min-w-0 break-words">{f.file.name}</span>
                  <span className="text-xs text-muted">{fmtSize(f.file.size)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={busy || !list.length} onClick={() => onSave(list)}>
          Добавить в базу
        </Button>
        <button type="button" onClick={onCancel} className={outline}>
          Отмена
        </button>
      </div>
    </section>
  );
}

function LessonEditor({
  lesson,
  no,
  total,
  subject,
  busy,
  run,
  onMove,
}: {
  lesson: BaseLesson;
  no: number;
  total: number;
  subject: Subject;
  busy: boolean;
  run: (fn: () => Promise<void>, done?: string) => Promise<void>;
  onMove: (d: 1 | -1) => void;
}) {
  const [topic, setTopic] = useState(lesson.topic);
  const [view, setView] = useState<BaseFile | null>(null);
  const saveTopic = () => {
    if (topic.trim() !== lesson.topic) void run(() => updateBaseLesson(lesson.id, { topic: topic.trim() }));
  };
  return (
    <section className="sp-glass space-y-5 rounded-3xl border px-4 py-5 sm:px-6" aria-label={`Урок ${no}`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold" style={{ color: SAT_COLORS[subject] }}>
            {SUBJECT_LABEL[subject]} · урок {no}
          </p>
          <div className="flex items-center gap-2 text-sm">
            <button type="button" disabled={busy || no === 1} onClick={() => onMove(-1)} className={outline} aria-label="Поднять урок выше">
              ↑
            </button>
            <button type="button" disabled={busy || no === total} onClick={() => onMove(1)} className={outline} aria-label="Опустить урок ниже">
              ↓
            </button>
            <button
              type="button"
              disabled={busy}
              className="px-2 text-xs text-burgundy hover:underline"
              onClick={() => {
                if (window.confirm(`Удалить урок ${no}${lesson.topic ? ` «${lesson.topic}»` : ""} с файлами? У групп он тоже пропадёт.`)) void run(() => deleteBaseLesson(lesson), "Урок удалён");
              }}
            >
              удалить урок
            </button>
          </div>
        </div>
        <Label htmlFor="ml-topic">Тема</Label>
        <Input id="ml-topic" value={topic} onChange={(e) => setTopic(e.target.value)} onBlur={saveTopic} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} placeholder="Words in Context" />
      </div>
      {(["slides", "task"] as const).map((kind, i) => (
        <Files key={kind} title={`${i + 1}. ${FILE_LABEL[kind]}`} kind={kind} lesson={lesson} busy={busy} run={run} onView={setView} viewing={view?.id} />
      ))}
      {view ? (
        <div className="rounded-2xl border border-navy/10 bg-white p-3">
          <div className="mb-2 flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-navy">Так увидят ученики: {view.title}</span>
            <button type="button" onClick={() => setView(null)} className="shrink-0 text-muted hover:text-navy">
              Закрыть
            </button>
          </div>
          <FileViewer key={view.id} path={view.path} mime={view.mime} title={view.title} />
        </div>
      ) : null}
      <Homework lesson={lesson} subject={subject} busy={busy} run={run} />
    </section>
  );
}

function Files({
  title,
  kind,
  lesson,
  busy,
  run,
  onView,
  viewing,
}: {
  title: string;
  kind: FileKind;
  lesson: BaseLesson;
  busy: boolean;
  run: (fn: () => Promise<void>, done?: string) => Promise<void>;
  onView: (f: BaseFile | null) => void;
  viewing?: string;
}) {
  const files = lesson.files.filter((f) => f.kind === kind);
  const [over, setOver] = useState(false);
  const upload = (list: File[]) =>
    void run(async () => {
      for (const f of list) await uploadMaterial(lesson, kind, f);
    }, "Файл загружен");
  return (
    <div>
      <h3 className="text-base font-semibold text-navy">{title}</h3>
      {files.length ? (
        <ul className="mt-2 space-y-2">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-navy/10 bg-white px-4 py-2">
              <span className="min-w-[10rem] flex-1 break-words text-sm text-navy">
                {f.title}
                <span className="block text-xs text-muted">{[f.pages ? `страниц: ${f.pages}` : "", fmtSize(f.size_bytes)].filter(Boolean).join(" · ")}</span>
              </span>
              <button type="button" onClick={() => onView(viewing === f.id ? null : f)} className={outline}>
                {viewing === f.id ? "Скрыть" : "Открыть"}
              </button>
              <button
                type="button"
                disabled={busy}
                className="text-xs text-burgundy hover:underline"
                onClick={() => {
                  if (window.confirm(`Удалить файл «${f.title}»?`)) void run(() => deleteMaterialFile(f), "Файл удалён");
                }}
              >
                удалить
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const list = Array.from(e.dataTransfer.files);
          if (list.length && !busy) upload(list);
        }}
        className={`mt-2 flex cursor-pointer flex-wrap items-center justify-center gap-x-2 rounded-2xl border border-dashed px-4 text-center text-sm ${files.length ? "py-2" : "py-5"} ${over ? "border-gold bg-gold/10" : "border-navy/25"} ${busy ? "pointer-events-none opacity-60" : "hover:border-gold"}`}
      >
        <span className="font-semibold text-gold">{files.length ? "+ Ещё файл" : "Выбрать файл"}</span>
        <span className="text-muted">или перетащите PDF, PNG, JPG</span>
        <input
          type="file"
          multiple
          accept={FILE_ACCEPT}
          className="sr-only"
          aria-label={`${FILE_LABEL[kind]}: файл`}
          disabled={busy}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (list.length) upload(list);
          }}
        />
      </label>
    </div>
  );
}

function Homework({ lesson, subject, busy, run }: { lesson: BaseLesson; subject: Subject; busy: boolean; run: (fn: () => Promise<void>, done?: string) => Promise<void> }) {
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState<HwTestRow[] | null>(null);
  const [pass, setPass] = useState(lesson.pass_pct);
  const sources = lesson.files.filter((f) => f.kind === "homework");

  const build = async (files: File[]) => {
    setError("");
    setStep("Готовлю файл…");
    try {
      const topics: TopicRow[] = (await loadResults().catch(() => null))?.topics ?? [];
      const parsed = await aiImport(files, { kind: "practice", topics, onProgress: setStep });
      const id = await createHomeworkTest(parsed, topics, { title: lesson.topic || parsed.title || "Домашка", section: subject });
      await run(() => updateBaseLesson(lesson.id, { homework_test_id: id, homework_ready: false }), "ИИ собрал домашку. Проверьте задания и ответы, потом нажмите «Проверено, выдавать».");
    } catch (err) {
      setError(`ИИ не смог разобрать файл: ${(err as Error).message}`);
    } finally {
      setStep("");
    }
  };
  const fromSources = async () => {
    try {
      const files = await Promise.all(sources.map(async (f) => new File([await downloadMaterial(f.path)], `${f.title}.${f.path.split(".").pop()}`, { type: f.mime })));
      await build(files);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div>
      <h3 className="text-base font-semibold text-navy">3. Домашка-тест</h3>
      {error ? <p className="mt-2 text-sm text-burgundy">{error}</p> : null}
      {step ? <p className="mt-2 text-sm text-navy" role="status">{step}</p> : null}
      {lesson.homework_test_id && lesson.homework ? (
        <div className="mt-2 space-y-3 rounded-2xl border border-gold/30 bg-gold/[0.06] px-4 py-4">
          <p className="text-sm text-navy">
            <span className="font-semibold">{lesson.homework.title}</span> · заданий: {lesson.homework.questions}
            <span className={`block text-xs ${lesson.homework_ready ? "text-emerald-700" : "text-burgundy"}`}>
              {lesson.homework_ready ? "Проверено. Группа получит её сама после урока." : "Ученики её пока не получат: проверьте задания и ответы."}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {!lesson.homework_ready ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => updateBaseLesson(lesson.id, { homework_ready: true }), "Домашка будет выдаваться после урока")}>
                Проверено, выдавать
              </Button>
            ) : null}
            <Link href={`/admin/tests/${lesson.homework_test_id}`} className={`inline-flex items-center ${outline}`}>
              Задания и ответы
            </Link>
            <Link href={`/admin/sat-homework/${lesson.homework_test_id}`} className={`inline-flex items-center ${outline}`}>
              Результаты
            </Link>
            <button
              type="button"
              disabled={busy}
              className="px-2 text-xs text-burgundy hover:underline"
              onClick={() => {
                if (window.confirm("Убрать домашку из урока? Сама домашка и результаты останутся во вкладке «Домашки».")) void run(() => updateBaseLesson(lesson.id, { homework_test_id: null, homework_ready: false }), "Домашка убрана из урока");
              }}
            >
              убрать из урока
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
            <span>Срок: до следующего занятия {SUBJECT_LABEL[subject]}</span>
            <label className="flex items-center gap-2">
              «Сдал» от, %
              <Input type="number" min={0} max={100} value={pass} onChange={(e) => setPass(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} onBlur={() => pass !== lesson.pass_pct && void run(() => updateBaseLesson(lesson.id, { pass_pct: pass }))} className="!w-20" />
            </label>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-3 rounded-2xl border border-dashed border-gold/50 px-4 py-4">
          <p className="text-sm text-muted">Загрузите файл с домашкой: PDF, Word или скриншоты. ИИ соберёт тест, а вы проверите ответы.</p>
          <div className="flex flex-wrap items-center gap-2">
            {sources.length ? (
              <Button type="button" disabled={busy || Boolean(step)} onClick={() => void fromSources()}>
                ✨ Собрать из «{sources[0].title}»
              </Button>
            ) : null}
            <label className={`inline-flex cursor-pointer items-center rounded-full px-5 py-2.5 text-sm font-semibold ${sources.length ? "border border-gold text-gold" : "bg-gold text-gold-ink"} ${busy || step ? "pointer-events-none opacity-60" : "hover:opacity-90"}`}>
              ✨ Собрать тест через ИИ
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.txt,image/png,image/jpeg,image/webp,application/pdf"
                className="sr-only"
                aria-label="Файлы домашки для ИИ"
                disabled={busy || Boolean(step)}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length) void build(files);
                }}
              />
            </label>
            {ready === null ? (
              <button type="button" className={outline} onClick={() => void loadHomeworkTests().then(setReady).catch((e) => setError((e as Error).message))}>
                Взять готовую
              </button>
            ) : (
              <Select
                aria-label="Готовая домашка"
                defaultValue=""
                disabled={busy}
                className="!w-72"
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) void run(() => updateBaseLesson(lesson.id, { homework_test_id: id, homework_ready: false }), "Домашка добавлена. Нажмите «Проверено, выдавать».");
                }}
              >
                <option value="">{ready.length ? "Выберите домашку" : "Готовых домашек нет"}</option>
                {ready.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.questions})
                  </option>
                ))}
              </Select>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
