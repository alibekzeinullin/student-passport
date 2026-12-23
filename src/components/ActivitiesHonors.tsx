"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchDeadlines, type Deadline } from "@/lib/deadlines";
import {
  ACTIVITY_LIMIT,
  GRADE_LEVELS,
  HONOR_LEVEL_LABELS,
  HONOR_LIMIT,
  HONOR_STRENGTH_LABELS,
  PORTFOLIO_CATEGORIES,
  TIMING_LABELS,
  deletePortfolioItem,
  gradesLabel,
  honorTitle,
  inHonors,
  kindOf,
  loadPortfolio,
  loadPortfolioByParentToken,
  reviewPortfolioItem,
  savePortfolioItem,
  setHonorStrength,
  setPortfolioOrder,
  type ActivityTiming,
  type HonorLevel,
  type HonorStrength,
  type PortfolioCategory,
  type PortfolioDraft,
  type PortfolioItem,
  type PortfolioKind,
} from "@/lib/portfolio";

type Mode = "admin" | "student" | "parent";

const STATUS: Record<PortfolioItem["status"], [string, string]> = {
  pending: ["на проверке", "bg-gold/15 text-gold"],
  approved: ["подтверждено", "bg-emerald-400/15 text-emerald-300"],
  rejected: ["нужно поправить", "bg-burgundy/15 text-burgundy"],
};

const LEVEL_TONE: Record<HonorLevel, string> = {
  international: "bg-gold/20 text-gold",
  national: "bg-gold/15 text-gold",
  regional: "bg-navy-soft/20 text-[#c3d2e8]",
  school: "bg-white/[0.06] text-[#b7c7de]",
};

const ACTIVITY_CATEGORIES = (Object.keys(PORTFOLIO_CATEGORIES) as PortfolioCategory[]).filter((c) => c !== "award");

function bySort(a: PortfolioItem, b: PortfolioItem) {
  return a.sort - b.sort || a.created_at.localeCompare(b.created_at);
}

function draftFor(studentId: string, kind: PortfolioKind, sort: number, item?: PortfolioItem): PortfolioDraft {
  if (item) {
    return {
      id: item.id,
      student_id: item.student_id,
      category: item.category,
      title: item.title,
      organization: item.organization,
      role: item.role,
      description: item.description,
      start_date: item.start_date,
      end_date: item.end_date,
      hours_per_week: item.hours_per_week,
      weeks_per_year: item.weeks_per_year,
      link: item.link,
      kind,
      grade_levels: item.grade_levels ?? [],
      timing: item.timing ?? null,
      recognition: item.recognition ?? null,
    };
  }
  return {
    student_id: studentId,
    category: kind === "honor" ? "award" : "club",
    title: "",
    organization: "",
    role: "",
    description: "",
    start_date: null,
    end_date: null,
    hours_per_week: null,
    weeks_per_year: null,
    link: "",
    kind,
    grade_levels: [],
    timing: kind === "activity" ? "school" : null,
    recognition: null,
    sort,
  };
}

/** Activities и Honors в формате Common App: порядок по приоритету, ученик добавляет — ментор подтверждает. */
export function ActivitiesHonors({
  studentId,
  mode,
  parentToken,
  onChanged,
}: {
  studentId: string;
  mode: Mode;
  parentToken?: string;
  /** Записи изменились — обновить карточку (балл, счётчик на вкладке) */
  onChanged?: () => void;
}) {
  const [results, setResults] = useState<Deadline[]>([]);
  const [items, setItems] = useState<PortfolioItem[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<PortfolioDraft | null>(null);
  const editable = mode !== "parent";

  const fetchList = useCallback(
    () => (mode === "parent" ? loadPortfolioByParentToken(parentToken ?? "") : loadPortfolio(studentId)),
    [mode, parentToken, studentId],
  );
  const reload = useCallback(async () => setItems(await fetchList()), [fetchList]);

  useEffect(() => {
    let cancelled = false;
    fetchList().then(
      (list) => !cancelled && setItems(list),
      () => !cancelled && setItems([]),
    );
    if (mode !== "parent") {
      fetchDeadlines(studentId).then(
        (list) => !cancelled && setResults(list.filter((d) => d.result)),
        () => undefined,
      );
    }
    return () => {
      cancelled = true;
    };
  }, [fetchList, mode, studentId]);

  const run = async (fn: () => Promise<void>) => {
    setError("");
    try {
      await fn();
      await reload();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не получилось сохранить");
    }
  };

  const { activities, honors } = useMemo(() => {
    const list = (items ?? []).filter((i) => mode === "admin" || i.status !== "rejected" || mode === "student");
    return {
      activities: list.filter((i) => kindOf(i) === "activity").sort(bySort),
      honors: list.filter((i) => kindOf(i) === "honor").sort(bySort),
    };
  }, [items, mode]);

  const move = (list: PortfolioItem[], id: string, dir: -1 | 1) => {
    const ids = list.map((i) => i.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setItems((prev) => (prev ? prev.map((x) => (ids.includes(x.id) ? { ...x, sort: ids.indexOf(x.id) } : x)) : prev));
    void run(() => setPortfolioOrder(ids));
  };

  if (items === null) return <div className="sp-glass rounded-3xl border px-5 py-5 text-sm text-muted">Загрузка…</div>;

  return (
    <div className="space-y-3">
      {error ? <p className="rounded-xl border border-burgundy/40 bg-burgundy/10 px-4 py-2 text-sm text-burgundy">{error}</p> : null}
      {editing ? (
        <ItemForm
          draft={editing}
          onCancel={() => setEditing(null)}
          onSave={(d) =>
            void run(async () => {
              await savePortfolioItem(d);
              setEditing(null);
            })
          }
        />
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-start">
        <ListCard
          title="Activities"
          hint="Как в Common App · самое важное — сверху"
          count={activities.length}
          limit={ACTIVITY_LIMIT}
          canAdd={editable && !editing}
          onAdd={() => setEditing(draftFor(studentId, "activity", activities.length))}
        >
          {activities.length === 0 ? <p className="text-sm text-muted">Пока ничего не добавлено.</p> : null}
          {activities.map((a, i) => (
            <li key={a.id} className="grid grid-cols-[24px_minmax(0,1fr)] gap-3 rounded-2xl border border-white/10 bg-field px-4 py-3.5 sm:grid-cols-[24px_minmax(0,1fr)_auto]">
              <span className="text-lg font-extrabold text-gold">{i + 1}</span>
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-wider text-muted">{PORTFOLIO_CATEGORIES[a.category]}</p>
                <p className="mt-0.5 text-[15px] font-semibold text-navy">
                  {a.role || a.title}
                  {a.organization ? <span className="font-normal text-muted"> · {a.organization}</span> : null}
                </p>
                {a.description ? <p className="mt-1 text-[13px] leading-relaxed text-[#d5dce6]">{a.description}</p> : null}
                <p className="mt-1.5 text-xs text-muted">
                  {[
                    gradesLabel(a.grade_levels),
                    a.timing ? TIMING_LABELS[a.timing] : "",
                    a.hours_per_week ? `${a.hours_per_week} ч/нед` : "",
                    a.weeks_per_year ? `${a.weeks_per_year} нед/год` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {a.mentor_comment && a.status === "rejected" ? <p className="mt-1 text-xs text-burgundy">Ментор: {a.mentor_comment}</p> : null}
              </div>
              <Controls
                item={a}
                mode={mode}
                first={i === 0}
                last={i === activities.length - 1}
                onUp={() => move(activities, a.id, -1)}
                onDown={() => move(activities, a.id, 1)}
                onEdit={() => setEditing(draftFor(studentId, "activity", i, a))}
                onReview={(status, comment) => void run(() => reviewPortfolioItem(a.id, status, comment))}
                onDelete={() => void run(() => deletePortfolioItem(a.id))}
              />
            </li>
          ))}
        </ListCard>

        <ListCard
          title="Honors"
          hint="Награды и места · самое важное — сверху"
          count={honors.length}
          limit={HONOR_LIMIT}
          canAdd={editable && !editing}
          onAdd={() => setEditing(draftFor(studentId, "honor", honors.length))}
        >
          {honors.length === 0 ? <p className="text-sm text-muted">Пока ничего не добавлено.</p> : null}
          {honors.map((h, i) => (
            <li key={h.id} className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-field px-4 py-3.5">
              <div className="flex items-start gap-3">
                <span className="text-lg font-extrabold text-gold">{i + 1}</span>
                <p className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-navy">{h.title}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pl-7">
                {h.recognition ? (
                  <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${LEVEL_TONE[h.recognition]}`}>
                    {HONOR_LEVEL_LABELS[h.recognition]}
                  </span>
                ) : null}
                {gradesLabel(h.grade_levels) ? (
                  <span className="rounded-md bg-navy-deep px-2 py-0.5 text-xs text-[#b7c7de]">{gradesLabel(h.grade_levels)}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pl-7 pt-2">
                {mode === "admin" ? (
                  <label className="flex items-center gap-2 text-xs text-muted">
                    Ментор:
                    <select
                      value={h.strength ?? ""}
                      onChange={(e) => void run(() => setHonorStrength(h.id, (e.target.value || null) as HonorStrength | null))}
                      className="rounded-lg border border-white/10 bg-surface px-2 py-1 text-xs text-navy"
                      aria-label={`Оценка награды «${h.title}»`}
                    >
                      <option value="">не оценено</option>
                      <option value="strong">сильное</option>
                      <option value="medium">среднее</option>
                    </select>
                  </label>
                ) : h.strength ? (
                  <span className={`text-xs font-semibold ${h.strength === "strong" ? "text-emerald-300" : "text-[#c3d2e8]"}`}>
                    {HONOR_STRENGTH_LABELS[h.strength]}
                  </span>
                ) : (
                  <span />
                )}
                <Controls
                  item={h}
                  mode={mode}
                  first={i === 0}
                  last={i === honors.length - 1}
                  onUp={() => move(honors, h.id, -1)}
                  onDown={() => move(honors, h.id, 1)}
                  onEdit={() => setEditing(draftFor(studentId, "honor", i, h))}
                  onReview={(status, comment) => void run(() => reviewPortfolioItem(h.id, status, comment))}
                  onDelete={() => void run(() => deletePortfolioItem(h.id))}
                  inline
                />
              </div>
              {h.mentor_comment && h.status === "rejected" ? <p className="pl-7 text-xs text-burgundy">Ментор: {h.mentor_comment}</p> : null}
            </li>
          ))}
          {editable && !editing && honors.length < HONOR_LIMIT
            ? results
                .filter((d) => !inHonors(items, d.title))
                .map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-gold/40 px-4 py-2.5 text-sm">
                    <span className="min-w-0 text-muted">Из «Возможностей»: {honorTitle(d)}</span>
                    <button
                      type="button"
                      onClick={() => setEditing({ ...draftFor(studentId, "honor", honors.length), title: honorTitle(d), recognition: null })}
                      className="shrink-0 font-semibold text-gold hover:underline"
                    >
                      Добавить
                    </button>
                  </li>
                ))
            : null}
          <li className="border-t border-white/10 pt-3 text-xs leading-relaxed text-muted">
            Уровень: школа · город/регион · страна · мир. Ментор отмечает, насколько награда сильная.
          </li>
        </ListCard>
      </div>
    </div>
  );
}

function ListCard({
  title,
  hint,
  count,
  limit,
  canAdd,
  onAdd,
  children,
}: {
  title: string;
  hint: string;
  count: number;
  limit: number;
  canAdd: boolean;
  onAdd: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="sp-glass rounded-3xl border px-5 py-5 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-navy">
            {title} <span className="text-[15px] font-medium text-muted">{count} / {limit}</span>
          </h3>
          <p className="mt-0.5 text-sm text-muted">{hint}</p>
        </div>
        {canAdd ? (
          <button
            type="button"
            onClick={onAdd}
            disabled={count >= limit}
            title={count >= limit ? `Максимум ${limit}` : undefined}
            className="shrink-0 rounded-xl border border-white/20 px-3.5 py-2 text-sm font-semibold text-navy transition hover:border-gold/60 disabled:opacity-40"
          >
            + Добавить
          </button>
        ) : null}
      </div>
      <ul className="mt-4 space-y-2.5">{children}</ul>
    </div>
  );
}

function Controls({
  item,
  mode,
  first,
  last,
  onUp,
  onDown,
  onEdit,
  onReview,
  onDelete,
  inline = false,
}: {
  item: PortfolioItem;
  mode: Mode;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onEdit: () => void;
  onReview: (status: PortfolioItem["status"], comment: string) => void;
  onDelete: () => void;
  inline?: boolean;
}) {
  const [st, tone] = STATUS[item.status];
  const canEdit = mode === "admin" || (mode === "student" && item.status !== "approved");
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${inline ? "" : "col-span-2 sm:col-span-1 sm:flex-col sm:items-end"}`}>
      {mode !== "parent" ? <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{st}</span> : null}
      {mode !== "parent" ? (
        <span className="flex items-center">
          <button type="button" onClick={onUp} disabled={first} aria-label="Выше по приоритету" className="rounded px-1.5 py-0.5 text-muted hover:text-navy disabled:opacity-30">
            ↑
          </button>
          <button type="button" onClick={onDown} disabled={last} aria-label="Ниже по приоритету" className="rounded px-1.5 py-0.5 text-muted hover:text-navy disabled:opacity-30">
            ↓
          </button>
          {canEdit ? (
            <button type="button" onClick={onEdit} className="rounded px-1.5 py-0.5 text-xs text-muted hover:text-navy hover:underline">
              Изменить
            </button>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              onClick={() => window.confirm(`Удалить «${item.title || item.role}»?`) && onDelete()}
              className="rounded px-1.5 py-0.5 text-sm text-muted hover:text-burgundy"
              aria-label="Удалить запись"
            >
              ×
            </button>
          ) : null}
        </span>
      ) : null}
      {mode === "admin" && item.status !== "approved" ? (
        <span className="flex items-center gap-1">
          <button type="button" onClick={() => onReview("approved", "")} className="rounded-lg bg-gold px-2.5 py-1 text-xs font-bold text-gold-ink">
            Подтвердить
          </button>
          <button
            type="button"
            onClick={() => {
              const c = window.prompt("Что поправить?", item.mentor_comment) ?? null;
              if (c !== null) onReview("rejected", c);
            }}
            className="rounded-lg border border-white/20 px-2.5 py-1 text-xs text-navy hover:border-burgundy/60"
          >
            Вернуть
          </button>
        </span>
      ) : null}
    </div>
  );
}

function ItemForm({ draft, onSave, onCancel }: { draft: PortfolioDraft; onSave: (d: PortfolioDraft) => void; onCancel: () => void }) {
  const [d, setD] = useState<PortfolioDraft>(draft);
  const [err, setErr] = useState("");
  const set = (p: Partial<PortfolioDraft>) => setD((x) => ({ ...x, ...p }));
  const honor = d.kind === "honor";
  const toggleGrade = (g: number) => {
    const cur = d.grade_levels ?? [];
    set({ grade_levels: cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g].sort((a, b) => a - b) });
  };
  const field = "mt-1 block w-full rounded-lg border border-white/10 bg-field px-3 py-2 text-sm text-navy outline-none focus:border-gold/60";

  const submit = () => {
    if (honor ? !d.title.trim() : !d.role.trim() && !d.title.trim()) return setErr(honor ? "Напишите название награды" : "Напишите роль или название");
    onSave(honor ? d : { ...d, title: d.title.trim() || d.role.trim() || d.organization.trim() });
  };

  return (
    <div className="sp-glass space-y-3 rounded-3xl border border-gold/40 px-5 py-5 sm:px-6">
      <h3 className="text-base font-semibold text-navy">{d.id ? "Изменить" : "Добавить"} · {honor ? "Honors" : "Activities"}</h3>
      {honor ? (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
          <label className="text-xs text-muted">
            Название награды · {d.title.length}/100
            <input value={d.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} className={field} placeholder="Призёр городского этапа олимпиады по информатике" />
          </label>
          <label className="text-xs text-muted">
            Уровень
            <select value={d.recognition ?? ""} onChange={(e) => set({ recognition: (e.target.value || null) as HonorLevel | null })} className={field}>
              <option value="">не указан</option>
              {(Object.keys(HONOR_LEVEL_LABELS) as HonorLevel[]).map((l) => (
                <option key={l} value={l}>
                  {HONOR_LEVEL_LABELS[l]}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-muted">
              Тип
              <select value={d.category} onChange={(e) => set({ category: e.target.value as PortfolioCategory })} className={field}>
                {ACTIVITY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {PORTFOLIO_CATEGORIES[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-muted">
              Роль · {d.role.length}/50
              <input value={d.role} maxLength={50} onChange={(e) => set({ role: e.target.value })} className={field} placeholder="Капитан команды" />
            </label>
            <label className="text-xs text-muted">
              Организация · {d.organization.length}/100
              <input value={d.organization} maxLength={100} onChange={(e) => set({ organization: e.target.value })} className={field} placeholder="Школьная сборная по футболу" />
            </label>
          </div>
          <label className="block text-xs text-muted">
            Что делали и чего добились · {d.description.length}/150
            <textarea value={d.description} maxLength={150} rows={2} onChange={(e) => set({ description: e.target.value })} className={field} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-muted">
              Когда
              <select value={d.timing ?? "school"} onChange={(e) => set({ timing: e.target.value as ActivityTiming })} className={field}>
                {(Object.keys(TIMING_LABELS) as ActivityTiming[]).map((t) => (
                  <option key={t} value={t}>
                    {TIMING_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-muted">
              Часов в неделю
              <input
                type="number"
                min={0}
                max={100}
                value={d.hours_per_week ?? ""}
                onChange={(e) => set({ hours_per_week: e.target.value === "" ? null : Number(e.target.value) })}
                className={field}
              />
            </label>
            <label className="text-xs text-muted">
              Недель в году
              <input
                type="number"
                min={0}
                max={52}
                value={d.weeks_per_year ?? ""}
                onChange={(e) => set({ weeks_per_year: e.target.value === "" ? null : Number(e.target.value) })}
                className={field}
              />
            </label>
          </div>
        </>
      )}
      <fieldset>
        <legend className="text-xs text-muted">Классы</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {GRADE_LEVELS.map((g) => {
            const on = (d.grade_levels ?? []).includes(g);
            return (
              <button
                key={g}
                type="button"
                onClick={() => toggleGrade(g)}
                aria-pressed={on}
                className={`rounded-full border px-3 py-1 text-sm ${on ? "border-gold bg-gold/15 text-gold" : "border-white/15 text-muted hover:text-navy"}`}
              >
                {g}
              </button>
            );
          })}
        </div>
      </fieldset>
      {err ? <p className="text-sm text-burgundy">{err}</p> : null}
      <div className="flex gap-2">
        <button type="button" onClick={submit} className="rounded-full bg-gold px-5 py-2 text-sm font-semibold text-gold-ink">
          Сохранить
        </button>
        <button type="button" onClick={onCancel} className="px-3 py-2 text-sm text-muted hover:text-navy">
          Отмена
        </button>
      </div>
      <p className="text-xs text-muted">После сохранения запись уходит ментору на подтверждение.</p>
    </div>
  );
}
