"use client";

import { useEffect, useMemo, useState } from "react";
import type { Career, CareerDirection, CareerEntrance, StudentProfile } from "@/lib/types";
import { CAREER_MAX_DIRECTIONS, MBTI_NAMES, withHistorySnapshot } from "@/lib/career";
import { HOLLAND_NAMES, HOLLAND_ORDER, clusterById, topHolland } from "@/lib/career-catalog";
import { fetchOpportunities, type Opportunity } from "@/lib/opportunities";
import { CareerCatalog, type CatalogPick } from "@/components/career/CareerCatalog";
import { TestInsight } from "@/components/career/TestInsight";
import { HOLLAND_ABOUT, hasHolland, mbtiInsight } from "@/lib/test-insight";

type Mode = "admin" | "student" | "parent";

const CONF_LABEL = { sure: "Точно", think: "Думаю" } as const;

function newId() {
  return `dir-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function formatDate(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
}

function monthYear(iso: string) {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
}

/** «Кем я хочу стать»: ученик выбирает до 3 направлений, ментор подтверждает; история по четвертям; входные тесты. */
export function CareerBlock({
  student,
  mode,
  onChange,
}: {
  student: StudentProfile;
  mode: Mode;
  onChange?: (career: Career) => void;
}) {
  const career = student.career;
  const editable = Boolean(onChange) && mode !== "parent";
  const [catalogOpen, setCatalogOpen] = useState(false);
  const top = topHolland(career.entrance?.holland);

  useEffect(() => {
    if (catalogOpen) document.getElementById("career-catalog")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [catalogOpen]);

  const save = (next: Career) => onChange?.(next);

  const add = (pick: CatalogPick) => {
    const dir: CareerDirection = {
      id: newId(),
      cluster: pick.cluster?.id ?? "",
      clusterName: pick.cluster?.name ?? pick.specialty,
      specialty: pick.specialty,
      confidence: pick.confidence,
      status: mode === "admin" ? "approved" : "pending",
      proposedAt: new Date().toISOString(),
    };
    const next = { ...career, directions: [...career.directions, dir].slice(0, CAREER_MAX_DIRECTIONS) };
    save(mode === "admin" ? withHistorySnapshot(next) : next);
    setCatalogOpen(false);
  };

  const approve = (id: string) =>
    save(withHistorySnapshot({ ...career, directions: career.directions.map((d) => (d.id === id ? { ...d, status: "approved" } : d)) }));

  const remove = (id: string) => {
    const next = { ...career, directions: career.directions.filter((d) => d.id !== id) };
    const wasApproved = career.directions.find((d) => d.id === id)?.status === "approved";
    save(wasApproved ? withHistorySnapshot(next) : next);
  };

  const move = (id: string, dir: -1 | 1) => {
    const list = [...career.directions];
    const i = list.findIndex((d) => d.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    save({ ...career, directions: list });
  };

  const free = CAREER_MAX_DIRECTIONS - career.directions.length;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-4">
        <div className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-navy">Кем я хочу стать</h3>
              <p className="mt-0.5 text-sm text-muted">До {CAREER_MAX_DIRECTIONS} направлений · ученик выбирает, ментор подтверждает</p>
            </div>
          </div>

          <ol className="mt-4 space-y-2.5">
            {career.directions.map((d, i) => {
              const pending = d.status === "pending";
              const ownPending = pending && mode === "student";
              return (
                <li
                  key={d.id}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-field px-4 py-3.5 sm:flex-nowrap ${
                    pending ? "border-dashed border-burgundy/70" : i === 0 ? "border-gold/70" : "border-white/10"
                  }`}
                >
                  <span className={`w-6 text-2xl font-bold ${i === 0 ? "text-gold" : "text-navy-soft"}`}>{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-navy">{d.clusterName}</p>
                    {d.specialty && d.specialty !== d.clusterName ? (
                      <p className="mt-0.5 text-sm text-muted">Специальность: {d.specialty}</p>
                    ) : null}
                    {pending ? (
                      <p className="mt-1 text-xs text-[#e8a0ad]">
                        {mode === "admin" ? "Ученик предложил" : "Отправлено ментору"}
                        {d.proposedAt ? ` ${formatDate(d.proposedAt)}` : ""} · ждёт подтверждения ментора
                      </p>
                    ) : null}
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-2 pl-9 sm:w-auto sm:justify-end sm:pl-0">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        d.confidence === "sure" ? "bg-gold/15 text-gold" : "bg-navy-soft/15 text-[#b7c7de]"
                      }`}
                    >
                      {CONF_LABEL[d.confidence]}
                    </span>
                    {editable && mode === "admin" && pending ? (
                      <>
                        <button
                          type="button"
                          onClick={() => approve(d.id)}
                          className="rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-gold-ink"
                        >
                          Подтвердить
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(d.id)}
                          className="rounded-lg border border-white/20 px-3 py-1.5 text-xs text-navy hover:border-burgundy/60"
                        >
                          Отклонить
                        </button>
                      </>
                    ) : null}
                    {editable && mode === "admin" ? (
                      <span className="flex items-center">
                        <button
                          type="button"
                          onClick={() => move(d.id, -1)}
                          disabled={i === 0}
                          aria-label={`Поднять «${d.clusterName}» выше`}
                          className="rounded px-1.5 py-1 text-muted hover:text-navy disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => move(d.id, 1)}
                          disabled={i === career.directions.length - 1}
                          aria-label={`Опустить «${d.clusterName}» ниже`}
                          className="rounded px-1.5 py-1 text-muted hover:text-navy disabled:opacity-30"
                        >
                          ↓
                        </button>
                        {!pending ? (
                          <button
                            type="button"
                            onClick={() => remove(d.id)}
                            aria-label={`Убрать «${d.clusterName}»`}
                            className="rounded px-1.5 py-1 text-muted hover:text-burgundy"
                          >
                            ×
                          </button>
                        ) : null}
                      </span>
                    ) : null}
                    {editable && ownPending ? (
                      <button type="button" onClick={() => remove(d.id)} className="text-xs text-muted hover:text-burgundy hover:underline">
                        Отменить
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
            {free > 0 ? (
              <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-dashed border-white/15 px-4 py-3 text-muted">
                <span className="w-6 text-2xl font-bold text-white/25">{career.directions.length + 1}</span>
                <span className="flex-1 text-sm">
                  {career.directions.length === 0 ? "Направление пока не выбрано" : "Ещё одно направление — по желанию"}
                </span>
                {editable && !catalogOpen ? (
                  <button type="button" onClick={() => setCatalogOpen(true)} className="pl-9 text-sm font-semibold text-gold hover:underline sm:pl-0">
                    + Выбрать из каталога
                  </button>
                ) : null}
              </li>
            ) : null}
          </ol>


          {career.history.length > 0 ? (
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Как менялся выбор</p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {career.history.map((h, i) => (
                  <span key={h.term} className="flex items-center gap-2">
                    {i > 0 ? (
                      <span className="text-white/30" aria-hidden>
                        →
                      </span>
                    ) : null}
                    <span
                      className={`rounded-lg border bg-field px-2.5 py-1 ${i === career.history.length - 1 ? "border-gold/60" : "border-white/10"}`}
                    >
                      <span className="text-muted">{h.term} ·</span> {h.labels.join(", ")}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {career.entrance ? (
          <TestInsight entrance={career.entrance} chosen={career.directions.map((d) => d.specialty)} onPick={editable && free > 0 ? add : undefined} />
        ) : null}

        {mode !== "parent" ? <DirectionOpportunities career={career} /> : null}
      </div>

      <EntranceTests entrance={career.entrance} editable={editable && mode === "admin"} onSave={(entrance) => save({ ...career, entrance })} />

      {catalogOpen && editable ? (
        <div id="career-catalog" className="scroll-mt-24 lg:order-first lg:col-span-2">
          <CareerCatalog top={top} onPick={add} onClose={() => setCatalogOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}

function DirectionOpportunities({ career }: { career: Career }) {
  const [all, setAll] = useState<Opportunity[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchOpportunities()
      .then((list) => !cancelled && setAll(list))
      .catch(() => !cancelled && setAll([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const clusters = career.directions.map((d) => clusterById(d.cluster)).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const picks = useMemo(() => {
    if (!all || clusters.length === 0) return [];
    const today = new Date().toISOString().slice(0, 10);
    const sections = new Set(clusters.flatMap((c) => c.oppSections));
    const tags = new Set(clusters.flatMap((c) => c.oppTags));
    return all
      .filter((o) => !o.hidden && o.dueDate && o.dueDate >= today)
      .filter((o) => sections.has(o.section) || o.tags.some((t) => tags.has(t)))
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))
      .slice(0, 4);
    // clusters меняются вместе с career
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, career.directions]);

  if (clusters.length === 0) return null;
  return (
    <div className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
      <h3 className="text-base font-semibold text-navy">Возможности по вашему направлению</h3>
      <p className="mt-0.5 text-sm text-muted">Из «Возможностей» — ближайшие дедлайны по {clusters.map((c) => c.name).join(", ")}</p>
      {all === null ? <p className="mt-3 text-sm text-muted">Загрузка…</p> : null}
      {all !== null && picks.length === 0 ? <p className="mt-3 text-sm text-muted">Пока нет открытых дедлайнов по этим направлениям.</p> : null}
      <ul className="mt-3 space-y-2">
        {picks.map((o) => (
          <li key={o.id}>
            <a
              href="/opportunities"
              className="flex items-center justify-between gap-3 rounded-xl bg-field px-4 py-3 transition hover:bg-white/[0.06]"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-navy">{o.shortName || o.name}</span>
                <span className="block truncate text-xs text-muted">{o.kind || o.topics}</span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-burgundy">
                до {new Date(`${o.dueDate}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EntranceTests({
  entrance,
  editable,
  onSave,
}: {
  entrance: CareerEntrance | null;
  editable: boolean;
  onSave: (e: CareerEntrance) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CareerEntrance>(
    () => entrance ?? { date: "", mbti: "", holland: {}, values: [], comment: "" },
  );
  const top = topHolland(entrance?.holland);
  const about = entrance ? mbtiInsight(entrance.mbti) : null;
  const max = Math.max(100, ...Object.values(entrance?.holland ?? {}).map((v) => v ?? 0));

  if (editing) {
    return (
      <div className="sp-glass space-y-3 rounded-3xl border px-5 py-5 sm:px-6">
        <h3 className="text-lg font-semibold text-navy">Входные тесты</h3>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-muted">
            Дата сдачи
            <input
              type="date"
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              className="mt-1 block w-full rounded-lg border border-white/10 bg-field px-2 py-1.5 text-sm text-navy"
            />
          </label>
          <label className="text-xs text-muted">
            MBTI
            <input
              value={draft.mbti}
              onChange={(e) => setDraft({ ...draft, mbti: e.target.value.toUpperCase().slice(0, 6) })}
              placeholder="INTJ"
              className="mt-1 block w-full rounded-lg border border-white/10 bg-field px-2 py-1.5 text-sm text-navy"
            />
          </label>
        </div>
        <fieldset>
          <legend className="text-xs text-muted">Holland Code — баллы по шкалам (0–100)</legend>
          <div className="mt-1 grid grid-cols-3 gap-2">
            {HOLLAND_ORDER.map((l) => (
              <label key={l} className="text-xs text-muted">
                {HOLLAND_NAMES[l]} ({l})
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={draft.holland[l] ?? ""}
                  onChange={(e) =>
                    setDraft({ ...draft, holland: { ...draft.holland, [l]: e.target.value === "" ? undefined : Number(e.target.value) } })
                  }
                  className="mt-1 block w-full rounded-lg border border-white/10 bg-field px-2 py-1.5 text-sm text-navy"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs text-muted">
          Ценности — топ-5 через запятую, по порядку
          <input
            value={draft.values.join(", ")}
            onChange={(e) => setDraft({ ...draft, values: e.target.value.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 5) })}
            placeholder="Развитие, Свобода, Семья, Достижения, Помощь людям"
            className="mt-1 block w-full rounded-lg border border-white/10 bg-field px-2 py-1.5 text-sm text-navy"
          />
        </label>
        <label className="block text-xs text-muted">
          Комментарий ментора
          <textarea
            value={draft.comment}
            onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
            rows={3}
            className="mt-1 block w-full rounded-lg border border-white/10 bg-field px-2 py-1.5 text-sm text-navy"
          />
        </label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              setEditing(false);
            }}
            className="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-gold-ink"
          >
            Сохранить
          </button>
          <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 text-sm text-muted hover:text-navy">
            Отмена
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sp-glass space-y-4 rounded-3xl border px-5 py-5 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-navy">Входные тесты</h3>
          <p className="mt-0.5 text-sm text-muted">
            {entrance?.date ? `Сданы при поступлении · ${monthYear(entrance.date)}` : "MBTI, Holland Code и ценности"}
          </p>
        </div>
        {editable ? (
          <button
            type="button"
            onClick={() => {
              setDraft(entrance ?? { date: "", mbti: "", holland: {}, values: [], comment: "" });
              setEditing(true);
            }}
            className="rounded-xl border border-white/20 px-3 py-1.5 text-sm text-navy hover:border-gold/60"
          >
            {entrance ? "Изменить" : "Внести"}
          </button>
        ) : null}
      </div>

      {!entrance ? (
        <p className="text-sm text-muted">Результаты пока не внесены.</p>
      ) : (
        <>
          {entrance.mbti ? (
            <div className="rounded-2xl bg-field px-4 py-3.5">
              <p className="text-xs text-muted">MBTI</p>
              <p className="mt-1 text-3xl font-extrabold tracking-wider text-gold">{entrance.mbti}</p>
              {/* «ISTJ-T» → «ISTJ»: буква -A/-T на название типа не влияет */}
              {MBTI_NAMES[entrance.mbti.slice(0, 4)] ? <p className="mt-0.5 text-sm text-muted">«{MBTI_NAMES[entrance.mbti.slice(0, 4)]}»</p> : null}
              {about ? (
                <>
                  <p className="mt-2.5 text-sm leading-relaxed text-navy">{about.about}</p>
                  <dl className="mt-2.5 space-y-1.5 text-sm">
                    <div>
                      <dt className="text-xs text-gold">Лучше всего получается</dt>
                      <dd className="text-navy">{about.works}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gold">Над чем работать</dt>
                      <dd className="text-navy">{about.watch}</dd>
                    </div>
                  </dl>
                </>
              ) : null}
            </div>
          ) : null}

          {top.length > 0 ? (
            <div className="rounded-2xl bg-field px-4 py-3.5">
              <div className="flex items-baseline justify-between">
                <p className="text-xs text-muted">Holland Code</p>
                <p className="text-xl font-extrabold tracking-[0.12em] text-gold">{top.join("")}</p>
              </div>
              {hasHolland(entrance) ? (
                <p className="mt-1 text-sm leading-relaxed text-navy">Больше всего интересно {top.slice(0, 2).map((l) => HOLLAND_ABOUT[l]).join(", а ещё ")}.</p>
              ) : null}
              <ul className="mt-2 space-y-1.5">
                {HOLLAND_ORDER.filter((l) => typeof entrance.holland[l] === "number")
                  .sort((a, b) => (entrance.holland[b] ?? 0) - (entrance.holland[a] ?? 0))
                  .map((l) => {
                    const v = entrance.holland[l] ?? 0;
                    return (
                      <li key={l} className="grid grid-cols-[140px_minmax(0,1fr)_32px] items-center gap-2 text-[13px]">
                        <span className="text-navy">
                          {HOLLAND_NAMES[l]} ({l})
                        </span>
                        <span className="h-2 rounded-full bg-white/10">
                          <span
                            className={`block h-2 rounded-full ${top.includes(l) ? "bg-gold" : "bg-navy-soft"}`}
                            style={{ width: `${Math.round((v / max) * 100)}%` }}
                          />
                        </span>
                        <span className="text-right text-muted">{v}</span>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ) : null}

          {entrance.values.length > 0 ? (
            <div className="rounded-2xl bg-field px-4 py-3.5">
              <p className="mb-2 text-xs text-muted">Ценности · топ-{entrance.values.length}</p>
              <ul className="flex flex-wrap gap-2 text-sm">
                {entrance.values.map((v, i) => (
                  <li key={v} className={`rounded-full px-3 py-1.5 ${i === 0 ? "bg-burgundy-deep font-semibold text-navy" : "bg-navy-deep text-navy"}`}>
                    {i + 1} · {v}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {entrance.comment ? (
            <div className="border-t border-white/10 pt-3">
              <p className="text-xs text-muted">Комментарий ментора</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-navy">{entrance.comment}</p>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
