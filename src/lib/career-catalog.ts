/**
 * Каталог направлений и специальностей для блока «Кем я хочу стать».
 * Первая версия, собрана вручную. Коды Holland (RIASEC) и метка «профессия будущего» проставлены приблизительно:
 * с базой O*NET и Атласом новых профессий РК НЕ сверены — сверить при расширении каталога.
 */

export type HollandLetter = "R" | "I" | "A" | "S" | "E" | "C";

export interface CatalogSpecialty {
  name: string;
  /** Примеры профессий */
  jobs: string;
  /** Код Holland, 2–3 буквы */
  code: string;
  /** Есть в Атласе новых профессий РК / растущее направление */
  future?: boolean;
}

export interface CatalogCluster {
  id: string;
  name: string;
  /** Разделы «Возможностей», которые подходят направлению */
  oppSections: string[];
  /** Теги «Возможностей», которые подходят направлению */
  oppTags: string[];
  specialties: CatalogSpecialty[];
}

export const HOLLAND_NAMES: Record<HollandLetter, string> = {
  R: "Практик",
  I: "Исследователь",
  A: "Творец",
  S: "Помощник",
  E: "Лидер",
  C: "Организатор",
};

export const HOLLAND_ORDER: HollandLetter[] = ["R", "I", "A", "S", "E", "C"];

export const CAREER_CATALOG: CatalogCluster[] = [
  {
    id: "it",
    name: "IT и данные",
    oppSections: ["cs", "hack"],
    oppTags: ["hack"],
    specialties: [
      { name: "Разработка ПО", jobs: "software engineer, backend, frontend", code: "ICR", future: true },
      { name: "Искусственный интеллект и ML", jobs: "ML-инженер, исследователь ИИ", code: "ICR", future: true },
      { name: "Data Science и аналитика", jobs: "data scientist, аналитик данных", code: "ICE", future: true },
      { name: "Кибербезопасность", jobs: "специалист по ИБ, пентестер", code: "ICR", future: true },
      { name: "Мобильная разработка", jobs: "iOS/Android-разработчик", code: "ICA" },
      { name: "Геймдев", jobs: "разработчик игр, геймдизайнер", code: "AIR" },
      { name: "Облачные системы и DevOps", jobs: "DevOps, cloud-инженер", code: "CIR", future: true },
      { name: "UX/UI и продуктовый дизайн", jobs: "UX-дизайнер, продуктовый дизайнер", code: "AIE" },
      { name: "Управление IT-продуктом", jobs: "product manager, project manager", code: "ECI" },
      { name: "Компьютерные науки (теория)", jobs: "исследователь, преподаватель CS", code: "IRC" },
      { name: "Блокчейн и финтех-разработка", jobs: "блокчейн-разработчик", code: "ICE", future: true },
      { name: "Робототехника и встраиваемые системы", jobs: "embedded-разработчик", code: "RIC", future: true },
    ],
  },
  {
    id: "eng",
    name: "Инженерия и технологии",
    oppSections: ["sci", "proj", "cs"],
    oppTags: ["science"],
    specialties: [
      { name: "Робототехника и мехатроника", jobs: "инженер-робототехник, мехатроник", code: "RIC", future: true },
      { name: "Аэрокосмическая инженерия", jobs: "инженер-конструктор ЛА, спутники", code: "IRC" },
      { name: "Электроника и микросхемы", jobs: "инженер-электроник, схемотехник", code: "IRC" },
      { name: "Биомедицинская инженерия", jobs: "медтехника, протезы, импланты", code: "IRS", future: true },
      { name: "Беспилотные системы", jobs: "инженер БПЛА, оператор дронов", code: "RIC", future: true },
      { name: "Материаловедение", jobs: "новые материалы, нанотехнологии", code: "IRC" },
      { name: "Машиностроение", jobs: "инженер-механик, конструктор", code: "RIC" },
      { name: "Автоматизация производства", jobs: "инженер АСУ ТП, промышленный IoT", code: "RCI", future: true },
      { name: "Химическая инженерия", jobs: "технолог, инженер-химик", code: "IRC" },
      { name: "Возобновляемая энергетика", jobs: "инженер СЭС и ВЭС", code: "RIC", future: true },
      { name: "Нефтегазовое дело", jobs: "инженер по бурению и добыче", code: "RCE" },
      { name: "Горное дело и металлургия", jobs: "горный инженер, металлург", code: "RCI" },
      { name: "Электроэнергетика", jobs: "инженер-энергетик, электрик", code: "RIC" },
      { name: "Автомобилестроение и электромобили", jobs: "инженер электромобилей", code: "RIC", future: true },
    ],
  },
  {
    id: "sci",
    name: "Наука и исследования",
    oppSections: ["sci", "math"],
    oppTags: ["science", "research", "math"],
    specialties: [
      { name: "Математика", jobs: "математик, исследователь", code: "ICA" },
      { name: "Физика", jobs: "физик, исследователь", code: "IRC" },
      { name: "Химия", jobs: "химик, лаборант-исследователь", code: "IRC" },
      { name: "Биология", jobs: "биолог, исследователь", code: "IRS" },
      { name: "Биотехнологии и генетика", jobs: "биотехнолог, генетик", code: "IRC", future: true },
      { name: "Экология и климат", jobs: "эколог, климатолог", code: "IRS", future: true },
      { name: "Геология и науки о Земле", jobs: "геолог, геофизик", code: "IRC" },
      { name: "Астрономия и космос", jobs: "астрофизик, исследователь космоса", code: "IAR" },
      { name: "Нейронауки", jobs: "нейробиолог, нейроисследователь", code: "ISR", future: true },
      { name: "Статистика и актуарное дело", jobs: "статистик, актуарий", code: "ICE" },
    ],
  },
  {
    id: "med",
    name: "Медицина и здоровье",
    oppSections: ["sci"],
    oppTags: ["science", "research"],
    specialties: [
      { name: "Лечебное дело (врач)", jobs: "терапевт, хирург, педиатр", code: "ISR" },
      { name: "Стоматология", jobs: "стоматолог", code: "IRS" },
      { name: "Фармация", jobs: "фармацевт, разработчик лекарств", code: "ICS" },
      { name: "Медицинские исследования", jobs: "клинический исследователь", code: "IRS", future: true },
      { name: "Общественное здоровье", jobs: "эпидемиолог, специалист ОЗ", code: "ISE" },
      { name: "Сестринское дело", jobs: "медсестра/медбрат", code: "SIC" },
      { name: "Реабилитация и физиотерапия", jobs: "физиотерапевт, эрготерапевт", code: "SIR" },
      { name: "Ветеринария", jobs: "ветеринарный врач", code: "IRS" },
      { name: "Цифровая медицина", jobs: "специалист по телемедицине, медицинский аналитик", code: "ICS", future: true },
      { name: "Спортивная медицина и нутрициология", jobs: "спортивный врач, нутрициолог", code: "SIR" },
    ],
  },
  {
    id: "biz",
    name: "Бизнес и менеджмент",
    oppSections: ["proj"],
    oppTags: ["business", "biz"],
    specialties: [
      { name: "Предпринимательство", jobs: "основатель стартапа", code: "ECA", future: true },
      { name: "Менеджмент", jobs: "руководитель, управляющий", code: "ECS" },
      { name: "Маркетинг", jobs: "маркетолог, бренд-менеджер", code: "EAC" },
      { name: "Цифровой маркетинг", jobs: "SMM, performance-маркетолог", code: "EAC", future: true },
      { name: "Управление проектами", jobs: "project manager", code: "ECS" },
      { name: "HR и управление людьми", jobs: "HR-менеджер, рекрутер", code: "SEC" },
      { name: "Логистика и цепи поставок", jobs: "менеджер по логистике", code: "CEI" },
      { name: "Бизнес-аналитика", jobs: "бизнес-аналитик", code: "CIE", future: true },
      { name: "Международный бизнес", jobs: "менеджер ВЭД", code: "ECS" },
      { name: "Продажи и развитие бизнеса", jobs: "business development", code: "ESC" },
    ],
  },
  {
    id: "fin",
    name: "Финансы и экономика",
    oppSections: ["proj", "math"],
    oppTags: ["business", "math"],
    specialties: [
      { name: "Экономика", jobs: "экономист, аналитик", code: "ICE" },
      { name: "Финансы и инвестиции", jobs: "финансовый аналитик, инвест-банкир", code: "CEI" },
      { name: "Бухгалтерия и аудит", jobs: "бухгалтер, аудитор", code: "CEI" },
      { name: "Финтех", jobs: "специалист финтех-продуктов", code: "ICE", future: true },
      { name: "Банковское дело", jobs: "банковский специалист", code: "CES" },
      { name: "Страхование и риски", jobs: "риск-менеджер, андеррайтер", code: "CEI" },
      { name: "Количественные финансы", jobs: "квант-аналитик", code: "ICE", future: true },
    ],
  },
  {
    id: "law",
    name: "Право и госуправление",
    oppSections: ["mun"],
    oppTags: ["humanities"],
    specialties: [
      { name: "Юриспруденция", jobs: "юрист, адвокат", code: "EIS" },
      { name: "Международное право", jobs: "юрист-международник", code: "EIS" },
      { name: "Международные отношения", jobs: "дипломат, аналитик", code: "SEI" },
      { name: "Государственное управление", jobs: "госслужащий, policy-аналитик", code: "ESC" },
      { name: "Политология", jobs: "политолог, аналитик", code: "IES" },
      { name: "IT-право и защита данных", jobs: "юрист по цифровому праву", code: "EIC", future: true },
      { name: "Криминалистика", jobs: "эксперт-криминалист", code: "IRC" },
    ],
  },
  {
    id: "edu",
    name: "Образование",
    oppSections: ["hum", "vol"],
    oppTags: ["humanities"],
    specialties: [
      { name: "Педагогика (учитель)", jobs: "учитель-предметник", code: "SAE" },
      { name: "Дошкольное образование", jobs: "воспитатель", code: "SAC" },
      { name: "EdTech и онлайн-обучение", jobs: "методист онлайн-курсов, learning designer", code: "SAI", future: true },
      { name: "Психология образования", jobs: "школьный психолог", code: "SIA" },
      { name: "Инклюзивное образование", jobs: "дефектолог, тьютор", code: "SIA" },
      { name: "Менеджмент в образовании", jobs: "директор, руководитель школы", code: "ESC" },
      { name: "Лингвистика и переводы", jobs: "лингвист, переводчик", code: "AIS" },
    ],
  },
  {
    id: "art",
    name: "Дизайн и искусство",
    oppSections: ["hum", "proj"],
    oppTags: ["humanities"],
    specialties: [
      { name: "Графический дизайн", jobs: "дизайнер, иллюстратор", code: "AER" },
      { name: "Дизайн одежды", jobs: "fashion-дизайнер", code: "AER" },
      { name: "Промышленный дизайн", jobs: "дизайнер продуктов", code: "ARI" },
      { name: "Анимация и 3D", jobs: "аниматор, 3D-художник", code: "ARI", future: true },
      { name: "Музыка и звук", jobs: "музыкант, саунд-дизайнер", code: "AER" },
      { name: "Кино и видео", jobs: "режиссёр, видеограф, монтажёр", code: "AER" },
      { name: "Изобразительное искусство", jobs: "художник", code: "ARE" },
      { name: "Дизайн интерьера", jobs: "дизайнер интерьера", code: "AER" },
    ],
  },
  {
    id: "media",
    name: "Медиа и коммуникации",
    oppSections: ["hum"],
    oppTags: ["humanities", "essay"],
    specialties: [
      { name: "Журналистика", jobs: "журналист, редактор", code: "AES" },
      { name: "PR и коммуникации", jobs: "PR-менеджер", code: "EAS" },
      { name: "Контент и блогинг", jobs: "контент-мейкер, блогер", code: "AES", future: true },
      { name: "Реклама", jobs: "креативщик, копирайтер", code: "AEC" },
      { name: "Медиаменеджмент", jobs: "продюсер, медиаменеджер", code: "EAS" },
    ],
  },
  {
    id: "arch",
    name: "Архитектура и строительство",
    oppSections: ["sci", "proj"],
    oppTags: ["science"],
    specialties: [
      { name: "Архитектура", jobs: "архитектор", code: "AIR" },
      { name: "Градостроительство и урбанистика", jobs: "урбанист, планировщик", code: "IEA", future: true },
      { name: "Строительная инженерия", jobs: "инженер-строитель", code: "RIC" },
      { name: "BIM-проектирование", jobs: "BIM-специалист", code: "RIC", future: true },
      { name: "Ландшафтная архитектура", jobs: "ландшафтный архитектор", code: "AIR" },
      { name: "Управление недвижимостью", jobs: "девелопер, риелтор", code: "ECS" },
    ],
  },
  {
    id: "green",
    name: "Энергетика и экология",
    oppSections: ["sci", "vol"],
    oppTags: ["science", "research"],
    specialties: [
      { name: "Возобновляемая энергетика", jobs: "инженер ВИЭ", code: "RIC", future: true },
      { name: "Экологический менеджмент", jobs: "эко-менеджер, ESG-специалист", code: "EIC", future: true },
      { name: "Водные ресурсы", jobs: "гидролог, инженер водоснабжения", code: "IRC" },
      { name: "Переработка отходов", jobs: "технолог переработки", code: "RIC", future: true },
      { name: "Климатическая политика", jobs: "климатический аналитик", code: "IES", future: true },
    ],
  },
  {
    id: "agro",
    name: "Сельское хозяйство и пища",
    oppSections: ["sci"],
    oppTags: ["science"],
    specialties: [
      { name: "Агрономия", jobs: "агроном", code: "RIC" },
      { name: "Агротехнологии и умные фермы", jobs: "агроинженер, оператор агродронов", code: "RIC", future: true },
      { name: "Пищевые технологии", jobs: "технолог пищевого производства", code: "IRC" },
      { name: "Зоотехния", jobs: "зоотехник", code: "RIS" },
      { name: "Агробизнес", jobs: "менеджер агробизнеса", code: "ECR" },
    ],
  },
  {
    id: "transport",
    name: "Транспорт и логистика",
    oppSections: ["sci", "proj"],
    oppTags: ["science", "business"],
    specialties: [
      { name: "Авиация (пилот)", jobs: "пилот, штурман", code: "RIC" },
      { name: "Авиатехника", jobs: "авиатехник, инженер ТО", code: "RIC" },
      { name: "Логистика", jobs: "логист, менеджер по цепям поставок", code: "CEI" },
      { name: "Умный транспорт", jobs: "инженер транспортных систем", code: "RIC", future: true },
      { name: "Морское дело", jobs: "судоводитель, инженер флота", code: "RCI" },
    ],
  },
  {
    id: "tourism",
    name: "Туризм и гостеприимство",
    oppSections: ["proj"],
    oppTags: ["business"],
    specialties: [
      { name: "Туризм", jobs: "менеджер по туризму", code: "ESC" },
      { name: "Гостиничный бизнес", jobs: "управляющий отелем", code: "ESC" },
      { name: "Ресторанный бизнес и кулинария", jobs: "шеф-повар, ресторатор", code: "ERA" },
      { name: "Event-менеджмент", jobs: "организатор мероприятий", code: "ESA" },
      { name: "Спорт и фитнес-менеджмент", jobs: "спортивный менеджер, тренер", code: "SER" },
    ],
  },
  {
    id: "social",
    name: "Психология и соцсфера",
    oppSections: ["hum", "vol"],
    oppTags: ["humanities"],
    specialties: [
      { name: "Психология", jobs: "психолог, психотерапевт", code: "SIA" },
      { name: "Социальная работа", jobs: "социальный работник", code: "SEC" },
      { name: "Социология", jobs: "социолог, исследователь", code: "ISA" },
      { name: "НКО и социальные проекты", jobs: "менеджер НКО, соцпредприниматель", code: "SEA", future: true },
      { name: "Философия и культурология", jobs: "философ, исследователь культуры", code: "AIS" },
      { name: "История и археология", jobs: "историк, археолог", code: "IAR" },
      { name: "Востоковедение и регионоведение", jobs: "востоковед, аналитик региона", code: "IAS" },
    ],
  },
];

export function clusterById(id: string): CatalogCluster | undefined {
  return CAREER_CATALOG.find((c) => c.id === id);
}

/** Буквы Holland ученика по убыванию баллов (первые 3). */
export function topHolland(scores: Partial<Record<HollandLetter, number>> | undefined): HollandLetter[] {
  if (!scores) return [];
  return HOLLAND_ORDER.filter((l) => typeof scores[l] === "number")
    .sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0))
    .slice(0, 3);
}

/** Подходит ли специальность: первые две буквы её кода встречаются в топ-3 ученика. */
export function hollandMatch(code: string, top: HollandLetter[]): boolean {
  if (top.length === 0) return false;
  const [a, b] = code.split("") as HollandLetter[];
  return top.includes(a) && (!b || top.includes(b));
}

/** Сколько специальностей направления подходят ученику (для сортировки). */
export function clusterFit(cluster: CatalogCluster, top: HollandLetter[]): number {
  return cluster.specialties.filter((s) => hollandMatch(s.code, top)).length;
}
