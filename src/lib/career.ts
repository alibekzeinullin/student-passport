import type { Career, CareerDirection, CareerEntrance, CareerHistoryEntry } from "@/lib/types";

export const CAREER_MAX_DIRECTIONS = 3;

export function emptyCareer(): Career {
  return { directions: [], history: [], entrance: null };
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function normalizeCareer(raw: unknown): Career {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const directions: CareerDirection[] = (Array.isArray(r.directions) ? r.directions : [])
    .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === "object")
    .map((d) => ({
      id: str(d.id) || `dir-${Math.random().toString(36).slice(2, 9)}`,
      cluster: str(d.cluster),
      clusterName: str(d.clusterName),
      specialty: str(d.specialty),
      confidence: (d.confidence === "sure" ? "sure" : "think") as CareerDirection["confidence"],
      status: (d.status === "approved" ? "approved" : "pending") as CareerDirection["status"],
      proposedAt: str(d.proposedAt),
    }))
    .slice(0, CAREER_MAX_DIRECTIONS);
  const history: CareerHistoryEntry[] = (Array.isArray(r.history) ? r.history : [])
    .filter((h): h is Record<string, unknown> => Boolean(h) && typeof h === "object")
    .map((h) => ({
      term: str(h.term),
      labels: Array.isArray(h.labels) ? h.labels.filter((x): x is string => typeof x === "string") : [],
      at: str(h.at),
    }));
  let entrance: CareerEntrance | null = null;
  if (r.entrance && typeof r.entrance === "object") {
    const e = r.entrance as Record<string, unknown>;
    const h = (e.holland && typeof e.holland === "object" ? e.holland : {}) as Record<string, unknown>;
    const holland: CareerEntrance["holland"] = {};
    for (const l of ["R", "I", "A", "S", "E", "C"] as const) {
      const v = num(h[l]);
      if (v !== undefined) holland[l] = v;
    }
    entrance = {
      date: str(e.date),
      mbti: str(e.mbti).toUpperCase(),
      holland,
      values: Array.isArray(e.values) ? e.values.filter((x): x is string => typeof x === "string") : [],
      comment: str(e.comment),
    };
  }
  return { directions, history, entrance };
}

/** Подпись четверти по дате: сентябрь–октябрь — I, ноябрь–декабрь — II, январь–март — III, апрель–май — IV. */
export function termLabel(d: Date = new Date()): string {
  const m = d.getMonth() + 1;
  const y = d.getFullYear();
  const startYear = m >= 8 ? y : y - 1;
  const q = m >= 8 && m <= 10 ? "I" : m >= 11 ? "II" : m <= 3 ? "III" : m <= 5 ? "IV" : "лето";
  const yy = `${startYear}–${String((startYear + 1) % 100).padStart(2, "0")}`;
  return q === "лето" ? `лето ${yy}` : `${q} четв · ${yy}`;
}

/** Записать в историю подтверждённые направления (одна запись на четверть, последняя версия). */
export function withHistorySnapshot(career: Career, now: Date = new Date()): Career {
  const labels = career.directions.filter((d) => d.status === "approved").map((d) => d.clusterName || d.specialty);
  const term = termLabel(now);
  const history = career.history.filter((h) => h.term !== term);
  if (labels.length > 0) history.push({ term, labels, at: now.toISOString() });
  return { ...career, history };
}

export const MBTI_NAMES: Record<string, string> = {
  INTJ: "Стратег",
  INTP: "Учёный",
  ENTJ: "Командир",
  ENTP: "Полемист",
  INFJ: "Активист",
  INFP: "Посредник",
  ENFJ: "Тренер",
  ENFP: "Борец",
  ISTJ: "Администратор",
  ISFJ: "Защитник",
  ESTJ: "Менеджер",
  ESFJ: "Консул",
  ISTP: "Виртуоз",
  ISFP: "Артист",
  ESTP: "Делец",
  ESFP: "Развлекатель",
};
