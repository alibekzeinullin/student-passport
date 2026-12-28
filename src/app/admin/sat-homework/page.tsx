"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RequireAuth } from "@/components/RequireAuth";
import { canOpenGroups } from "@/lib/staff";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Field";
import { MathText } from "@/components/tests/MathText";
import { useDraft } from "@/lib/draft";
import { createClient } from "@/lib/supabase/client";
import { loadResults, type TopicRow } from "@/lib/results";
import type { ImportResult } from "@/lib/test-import";
import { aiImport } from "@/lib/ai-import";
import { createHomework, fmtDeadline, loadHomeworkTests, type HwTestRow } from "@/lib/hw-site";

interface GroupOpt {
  id: string;
  name: string;
}

/** Завтра, 18:00 по Астане — срок по умолчанию */
function defaultDeadline(): { date: string; time: string } {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  return { date: d.toLocaleDateString("sv-SE", { timeZone: "Asia/Almaty" }), time: "18:00" };
}

export default function SatHomeworkPage() {
  const router = useRouter();
  const [list, setList] = useState<HwTestRow[] | null>(null);
  const [groups, setGroups] = useState<GroupOpt[]>([]);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useDraft("sathw:creating", false);

  const reload = useCallback(async () => {
    try {
      const supabase = createClient();
      const [tests, mine, all, res] = await Promise.all([
        loadHomeworkTests(),
        supabase.rpc("my_sat_groups"),
        supabase.from("groups").select("id, name").eq("course_id", "sat").eq("archived", false).order("name"),
        loadResults().catch(() => null),
      ]);
      const allowed = new Set(((mine.data as string[] | null) ?? []).map(String));
      setGroups(((all.data as GroupOpt[]) ?? []).filter((g) => allowed.has(g.id)));
      setTopics(res?.topics ?? []);
      setList(tests);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? "—";

  return (
    <RequireAuth role={["admin", "staff"]} allow={canOpenGroups}>
      <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">SAT</p>
            <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Домашки</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Ученики решают дома, без таймера, попытка одна. Время решения видно в результатах. Правильные ответы ученик увидит после срока. Отметка ДЗ на
              следующем занятии подставится сама — по вашему порогу «сдал».
            </p>
          </div>
          {!creating ? (
            <Button type="button" onClick={() => setCreating(true)}>
              + Новая домашка
            </Button>
          ) : null}
        </div>

        {error ? <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</p> : null}

        {creating ? (
          <NewHomework
            groups={groups}
            topics={topics}
            onCancel={() => setCreating(false)}
            onCreated={(id) => {
              setCreating(false);
              router.push(`/admin/sat-homework/${id}`);
            }}
          />
        ) : null}

        {list === null ? (
          !error ? <p className="text-muted">Загрузка…</p> : null
        ) : list.length ? (
          <ul className="space-y-2">
            {list.map((t) => {
              const next = t.assignments.map((a) => a.closes_at).filter(Boolean).sort().pop() ?? null;
              const open = next ? new Date(next) > new Date() : false;
              return (
                <li key={t.id}>
                  <Link href={`/admin/sat-homework/${t.id}`} className="sp-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 hover:border-gold/50">
                    <span className="min-w-0">
                      <span className="block font-medium text-navy">{t.title}</span>
                      <span className="block text-xs text-muted">
                        {t.questions} задан. · {t.assignments.map((a) => groupName(a.group_id)).join(", ") || "не назначена"}
                      </span>
                    </span>
                    <span className={`rounded-full px-3 py-1 text-xs ${open ? "bg-gold/15 text-gold" : "border border-white/15 text-muted"}`}>
                      {next ? `${open ? "до" : "срок был"} ${fmtDeadline(next)}` : "без срока"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">Домашек пока нет. Нажмите «+ Новая домашка» и загрузите PDF, Word или скриншоты — ИИ разложит задания и ответы.</p>
        )}
      </div>
    </RequireAuth>
  );
}

function NewHomework({
  groups,
  topics,
  onCancel,
  onCreated,
}: {
  groups: GroupOpt[];
  topics: TopicRow[];
  onCancel: () => void;
  onCreated: (testId: string) => void;
}) {
  const dl = defaultDeadline();
  // набранное и разобранное ИИ остаётся, если уйти на другую страницу и вернуться
  const [title, setTitle, f1] = useDraft("sathw:title", "");
  const [section, setSection, f2] = useDraft<"verbal" | "math">("sathw:section", "verbal");
  const [picked, setPicked, f3] = useDraft<string[]>("sathw:groups", []);
  const [date, setDate, f4] = useDraft("sathw:date", dl.date);
  const [time, setTime, f5] = useDraft("sathw:time", dl.time);
  const [pass, setPass, f6] = useDraft("sathw:pass", 60);
  const [parsed, setParsed, f7] = useDraft<ImportResult | null>("sathw:parsed", null);
  const forget = () => [f1, f2, f3, f4, f5, f6, f7].forEach((f) => f());
  const [step, setStep] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const total = parsed?.sections.reduce((s, x) => s + x.questions.length, 0) ?? 0;
  const read = async (files: File[]) => {
    setBusy(true);
    setError("");
    try {
      const r = await aiImport(files, { kind: "practice", topics, onProgress: setStep });
      setParsed(r);
      setTitle((t) => (t.trim() ? t : r.title));
      const firstSection = r.sections[0]?.section;
      if (firstSection) setSection(firstSection);
    } catch (err) {
      setError(`ИИ не смог разобрать файл: ${(err as Error).message}`);
    } finally {
      setStep("");
      setBusy(false);
    }
  };

  const ready = parsed && total > 0 && title.trim() && picked.length && date && time;

  return (
    <section className="sp-glass space-y-4 rounded-3xl border border-gold/40 px-5 py-5 sm:px-6" aria-label="Новая домашка">
      <div className="flex items-center justify-between">
        <h3 className="text-lg text-navy">Новая домашка</h3>
        <button
          type="button"
          onClick={() => {
            forget();
            onCancel();
          }}
          className="text-sm text-muted hover:text-navy">
          Отмена
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="hw-title">Название</Label>
          <Input id="hw-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Boundaries: запятые и точка с запятой" />
        </div>
        <div>
          <Label htmlFor="hw-section">Предмет</Label>
          <Select id="hw-section" value={section} onChange={(e) => setSection(e.target.value as "verbal" | "math")}>
            <option value="verbal">Verbal</option>
            <option value="math">Math</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="hw-pass">«Сдал» — от, %</Label>
          <Input id="hw-pass" type="number" min={0} max={100} value={pass} onChange={(e) => setPass(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
          <p className="mt-1 text-xs text-muted">Лучшая попытка от этого процента — «сдал», ниже — «частично», не сдал к сроку — «нет».</p>
        </div>
        <div>
          <Label htmlFor="hw-date">Срок сдачи</Label>
          <div className="flex gap-2">
            <Input id="hw-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <Input id="hw-time" aria-label="Время срока" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="!w-32" />
          </div>
        </div>
        <div>
          <Label>Группы</Label>
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => {
              const on = picked.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(on ? picked.filter((x) => x !== g.id) : [...picked, g.id])}
                  className={`rounded-full border px-3 py-1.5 text-sm ${on ? "border-gold bg-gold/15 font-semibold text-navy" : "border-white/15 text-navy hover:border-gold/60"}`}
                >
                  {on ? "✓ " : ""}
                  {g.name}
                </button>
              );
            })}
            {!groups.length ? <span className="text-sm text-muted">У вас нет групп SAT.</span> : null}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-gold/30 bg-gold/[0.06] px-4 py-4">
        <label className={`inline-flex cursor-pointer items-center rounded-full bg-gold px-5 py-2.5 text-sm font-semibold text-gold-ink ${busy ? "opacity-60" : "hover:opacity-90"}`}>
          {step ? "ИИ работает…" : parsed ? "✨ Загрузить другой файл" : "✨ Загрузить задания через ИИ"}
          <input
            type="file"
            multiple
            accept=".pdf,.docx,.txt,image/png,image/jpeg,image/webp,application/pdf"
            className="sr-only"
            aria-label="Файлы домашки для ИИ"
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) void read(files);
            }}
          />
        </label>
        <p className="mt-2 text-xs text-muted">PDF, Word или скриншоты — как есть. ИИ разложит задания, варианты и ответы.</p>
        {step ? (
          <p className="mt-2 text-sm text-navy" role="status">
            {step}
          </p>
        ) : null}
        {error ? <p className="mt-2 text-sm text-burgundy">{error}</p> : null}
        {parsed ? (
          <div className="mt-3 space-y-2">
            <p className="text-sm text-navy">
              Заданий: <span className="font-semibold">{total}</span>
            </p>
            {parsed.warnings.length ? (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
                {parsed.warnings.slice(0, 12).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            ) : null}
            {parsed.sections[0]?.questions[0] ? (
              <div className="rounded-xl border border-white/10 px-3 py-2 text-sm">
                <p className="text-xs text-muted">Задание 1:</p>
                <MathText text={parsed.sections[0].questions[0].stem} className="text-navy" />
              </div>
            ) : null}
            <p className="text-xs text-muted">Задания и ответы можно поправить после создания.</p>
          </div>
        ) : null}
      </div>

      <Button
        type="button"
        disabled={!ready || busy}
        onClick={async () => {
          if (!parsed) return;
          setBusy(true);
          setError("");
          try {
            const id = await createHomework(parsed, topics, {
              title: title.trim(),
              section,
              groupIds: picked,
              closesAt: `${date}T${time}:00+05:00`,
              passPct: pass,
            });
            forget();
            onCreated(id);
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy && !step ? "Публикую…" : "Опубликовать домашку"}
      </Button>
      {!ready && parsed ? <p className="text-xs text-muted">Нужны название, хотя бы одна группа и срок.</p> : null}
    </section>
  );
}
