import type { Skill } from "./types";

/**
 * Навыки: топ навыков работодателей из WEF Future of Jobs Report 2027
 * и навыки программы TODAY Scholars (program: true, метка TS), в 4 группах.
 */
export const SKILL_GROUPS = ["Технологии и ИИ", "Мышление", "Я сам", "С людьми"] as const;
export const OTHER_SKILL_GROUP = "Другие";

export const SKILLS_SOURCE = "WEF Future of Jobs Report 2027";

interface DefaultSkill {
  name: string;
  group: (typeof SKILL_GROUPS)[number];
  program?: boolean;
  /** Старые названия, под которыми навык уже мог лежать у ученика */
  aliases?: string[];
}

export const DEFAULT_SKILLS: DefaultSkill[] = [
  { name: "ИИ-грамотность", group: "Технологии и ИИ" },
  { name: "ИИ, автоматизация и данные", group: "Технологии и ИИ" },
  { name: "Цифровая грамотность и гигиена", group: "Технологии и ИИ", program: true, aliases: ["Цифровая гигиена"] },
  { name: "Аналитическое и системное мышление", group: "Мышление" },
  { name: "Творческое мышление", group: "Мышление" },
  { name: "Навык написания эссе", group: "Мышление", program: true, aliases: ["Навык написания Эссе"] },
  { name: "Гибкость и устойчивость", group: "Я сам" },
  { name: "Любознательность и учёба всю жизнь", group: "Я сам" },
  { name: "Тайм-менеджмент и самодисциплина", group: "Я сам", program: true },
  { name: "Лидерство и работа в команде", group: "С людьми", program: true },
  { name: "Коммуникация и самопрезентация", group: "С людьми", program: true, aliases: ["Навыки коммуникации и самопрезентация"] },
  { name: "Активное слушание и эмпатия", group: "С людьми" },
];

/** Названия навыков по умолчанию (для совместимости). */
export const DEFAULT_SKILL_NAMES = DEFAULT_SKILLS.map((s) => s.name);

const norm = (s: string) => s.trim().toLowerCase();

function blank(prefix: string, d: DefaultSkill, index: number): Skill {
  return {
    id: `${prefix}-skill-${index + 1}`,
    name: d.name,
    status: "К освоению",
    notes: "",
    group: d.group,
    program: Boolean(d.program),
    self1: null,
    self2: null,
    mentor1: null,
    mentor2: null,
    proof: "",
  };
}

export function createDefaultSkills(prefix: string): Skill[] {
  return DEFAULT_SKILLS.map((d, i) => blank(prefix, d, i));
}

/** Навыки по умолчанию + свои навыки ученика; старые записи сохраняют статус и заметки. */
export function ensureDefaultSkills(prefix: string, skills: Skill[] = []): Skill[] {
  const used = new Set<string>();
  const defaults = DEFAULT_SKILLS.map((d, index) => {
    const names = [d.name, ...(d.aliases ?? [])].map(norm);
    const existing = skills.find((s) => !used.has(s.id) && names.includes(norm(s.name)));
    if (!existing) return blank(prefix, d, index);
    used.add(existing.id);
    return { ...blank(prefix, d, index), ...existing, name: d.name, group: d.group, program: Boolean(d.program) };
  });
  const extras = skills
    .filter((s) => !used.has(s.id))
    .map((s) => ({ ...s, group: OTHER_SKILL_GROUP, program: false }));
  return [...defaults, ...extras];
}
