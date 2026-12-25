import type { CareerEntrance } from "@/lib/types";
import { CAREER_CATALOG, HOLLAND_NAMES, HOLLAND_ORDER, type CatalogCluster, type CatalogSpecialty, type HollandLetter } from "@/lib/career-catalog";

/**
 * Разбор входных тестов: что значит тип и какие сферы подходят.
 * Тексты готовые, подбор считается по баллам (ИИ не вызывается) — у одинаковых результатов одинаковый ответ.
 * Holland (интересы) решает, MBTI (стиль работы) только чуть поднимает близкие сферы.
 */

interface MbtiInsight {
  /** Что это за человек, без рода */
  about: string;
  /** Как лучше учиться и работать */
  works: string;
  /** На что обратить внимание */
  watch: string;
  /** Близкие направления каталога, по порядку */
  clusters: string[];
}

export const MBTI_INSIGHT: Record<string, MbtiInsight> = {
  INTJ: { about: "Видит картину целиком и строит план на годы вперёд. Любит разбираться самостоятельно.", works: "Сложная долгая задача и свобода в том, как её решать", watch: "Рассказывать о своих идеях раньше, чем они станут идеальными", clusters: ["it", "sci", "eng", "fin"] },
  INTP: { about: "Хочет понять, как всё устроено. Находит слабые места в логике и придумывает необычные решения.", works: "Вопрос без готового ответа и время подумать", watch: "Доводить до конца: ставить короткие сроки и показывать черновик", clusters: ["it", "sci", "eng", "social"] },
  ENTJ: { about: "Быстро берёт на себя руководство, ставит цель и собирает под неё людей.", works: "Ответственность за результат и понятная вершина, к которой идти", watch: "Выслушивать команду до того, как принято решение", clusters: ["biz", "fin", "law", "it"] },
  ENTP: { about: "Генератор идей: любит спорить, пробовать новое и смотреть на задачу с неожиданной стороны.", works: "Дебаты, хакатоны, старт нового проекта", watch: "Не бросать, когда новизна прошла: одна идея до результата", clusters: ["biz", "media", "it", "law"] },
  INFJ: { about: "Хорошо понимает людей и думает о том, зачем всё это нужно. Важны смысл и польза.", works: "Дело, которое кому-то помогает, и спокойная работа один на один", watch: "Не брать на себя слишком много и просить о помощи", clusters: ["social", "edu", "med", "media"] },
  INFP: { about: "Живёт идеями и ценностями, тонко чувствует слова и настроение. Делает хорошо то, во что верит.", works: "Творческая задача, где можно вложить своё", watch: "Делить большую мечту на маленькие шаги со сроками", clusters: ["art", "media", "social", "edu"] },
  ENFJ: { about: "Заряжает других и помогает им расти. Легко собирает команду вокруг общего дела.", works: "Работа с людьми: вести группу, выступать, организовывать", watch: "Оставлять время на собственные цели, а не только на чужие", clusters: ["edu", "social", "media", "biz"] },
  ENFP: { about: "Полон энергии и интереса к людям, замечает возможности там, где другие их не видят.", works: "Живое общение, творчество и смена задач", watch: "Выбирать два-три дела вместо десяти", clusters: ["media", "art", "social", "edu"] },
  ISTJ: { about: "Надёжность и порядок: проверяет факты, держит слово, замечает детали.", works: "Ясные правила, план и точный критерий, что сделано хорошо", watch: "Пробовать новое без полной инструкции", clusters: ["fin", "eng", "law", "it"] },
  ISFJ: { about: "Заботится о людях делом: внимательно, терпеливо и без лишнего шума.", works: "Понятная задача, где видно, кому она помогла", watch: "Говорить о своих успехах и желаниях вслух", clusters: ["med", "edu", "social", "agro"] },
  ESTJ: { about: "Организатор: любит порядок, ясные правила и результат. Распределяет задачи и следит, чтобы всё было сделано.", works: "Роль, где можно управлять людьми, сроками или процессом", watch: "Быть гибче, когда план меняется, и слышать тех, кто думает иначе", clusters: ["biz", "fin", "law", "transport"] },
  ESFJ: { about: "Душа команды: чувствует, кому нужна поддержка, и умеет всех объединить.", works: "Командная работа и благодарность от людей", watch: "Принимать решения, даже если они понравятся не всем", clusters: ["edu", "med", "tourism", "social"] },
  ISTP: { about: "Понимает вещи руками: разобрать, починить, проверить на деле. Спокоен в сложной ситуации.", works: "Практика, инструменты и минимум теории без применения", watch: "Планировать дальше ближайшей недели", clusters: ["eng", "transport", "it", "agro"] },
  ISFP: { about: "Чувствует красоту и настроение, ценит свободу и выражает себя через то, что делает.", works: "Творческая практика в своём темпе", watch: "Показывать работы другим и не бояться оценки", clusters: ["art", "arch", "med", "green"] },
  ESTP: { about: "Человек действия: быстро решает, рискует и учится на ходу.", works: "Соревнования, переговоры, задачи с быстрым результатом", watch: "Думать о последствиях на шаг дальше", clusters: ["biz", "transport", "tourism", "eng"] },
  ESFP: { about: "Легко находит общий язык с людьми, любит сцену и живые впечатления.", works: "Выступления, мероприятия, обучение через практику", watch: "Не откладывать скучное, но важное", clusters: ["art", "tourism", "media", "edu"] },
};

export const HOLLAND_ABOUT: Record<HollandLetter, string> = {
  R: "работать руками и с техникой",
  I: "исследовать и искать причины",
  A: "придумывать и создавать",
  S: "помогать людям и объяснять",
  E: "вести за собой и договариваться",
  C: "наводить порядок в данных и делах",
};

export function mbtiInsight(mbti: string): MbtiInsight | null {
  return MBTI_INSIGHT[mbti.trim().toUpperCase().slice(0, 4)] ?? null;
}

export interface FieldSuggestion {
  cluster: CatalogCluster;
  specialties: CatalogSpecialty[];
  /** «Организатор 92 · Лидер 86» — какие шкалы совпали; пусто, если подбор только по MBTI */
  why: string;
  /** Близко и к типу MBTI */
  mbti: boolean;
}

const WEIGHTS = [3, 2, 1];
const MBTI_BONUS = 0.05;

function fit(code: string, scores: Partial<Record<HollandLetter, number>>): number {
  const letters = code.split("") as HollandLetter[];
  const max = Math.max(1, ...Object.values(scores).map((v) => v ?? 0));
  const total = letters.reduce((n, _, i) => n + (WEIGHTS[i] ?? 1), 0);
  return letters.reduce((n, l, i) => n + (WEIGHTS[i] ?? 1) * ((scores[l] ?? 0) / max), 0) / total;
}

/** Есть ли по чему считать: внесены баллы хотя бы трёх шкал. */
export function hasHolland(e: CareerEntrance): boolean {
  return HOLLAND_ORDER.filter((l) => typeof e.holland[l] === "number").length >= 3;
}

/** Три подходящие сферы и по три специальности в каждой. */
export function suggestFields(e: CareerEntrance | null, count = 3): FieldSuggestion[] {
  if (!e) return [];
  const near = mbtiInsight(e.mbti)?.clusters ?? [];
  if (!hasHolland(e)) {
    return near.slice(0, count).flatMap((id) => {
      const cluster = CAREER_CATALOG.find((c) => c.id === id);
      return cluster ? [{ cluster, specialties: cluster.specialties.slice(0, 3), why: "", mbti: true }] : [];
    });
  }
  return CAREER_CATALOG.map((cluster) => {
    const ranked = cluster.specialties.map((s) => ({ s, v: fit(s.code, e.holland) })).sort((a, b) => b.v - a.v).slice(0, 3);
    const mean = ranked.reduce((n, r) => n + r.v, 0) / Math.max(1, ranked.length);
    const mbti = near.includes(cluster.id);
    // какие шкалы ученика «сработали»: первые две буквы кодов подобранных специальностей
    const letters = [...new Set(ranked.flatMap((r) => r.s.code.slice(0, 2).split("") as HollandLetter[]))]
      .sort((a, b) => (e.holland[b] ?? 0) - (e.holland[a] ?? 0))
      .slice(0, 2)
      .filter((l, i) => i === 0 || (e.holland[l] ?? 0) >= 50);
    return { cluster, specialties: ranked.map((r) => r.s), why: letters.map((l) => `${HOLLAND_NAMES[l]} ${e.holland[l] ?? 0}`).join(" · "), mbti, score: mean + (mbti ? MBTI_BONUS : 0) };
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ cluster, specialties, why, mbti }) => ({ cluster, specialties, why, mbti }));
}
