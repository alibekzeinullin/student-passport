import type { PortfolioItem } from "@/lib/portfolio";

export type UserRole = "student" | "admin" | "staff" | "parent";

export type AccessMode = "student" | "admin" | "parent";

export type EducationSystem = "IB" | "AP" | "A-Level" | "Национальная";

/** Как делится учебный год в школе ученика */
export type TermSystem = "quarters" | "trimesters" | "semesters";

/** Активный ученик или приостановил обучение */
export type StudentStatus = "active" | "paused";

export type AcademicActivityStatus =
  | "В планах"
  | "Подана"
  | "В процессе"
  | "Завершено";

export type AcademicActivityType =
  | "Олимпиада"
  | "Хакатон"
  | "Academic Honor"
  | "Конкурс"
  | "Другое";

export type ProjectStatus =
  | "Идея"
  | "В работе"
  | "Завершён"
  | "На паузе";

export type BookStatus = "В планах" | "Читаю" | "Прочитано";

export type SkillStatus = "К освоению" | "В процессе" | "Освоен";

export interface GpaRecord {
  startMonthLabel: string;
  start: number | null;
  january2027: number | null;
  july2027: number | null;
}

export interface TestScores {
  sat: number | null;
  ielts: number | null;
  satTarget: number | null;
  ieltsTarget: number | null;
  cambridgeTest: number | null;
  cambridgeTestTarget: number | null;
  /** Сдачи Cambridge по порядку; cambridgeTest = балл последней */
  cambridgeAttempts?: CambridgeAttempt[];
}

export interface CambridgeAttempt {
  id: string;
  /** ISO-дата (YYYY-MM-DD); у первой сдачи — месяц, когда ученик пришёл */
  date: string;
  score: number;
  note?: string;
}

export interface MentorSummary {
  monthlyComment: string;
  nextMonthFocus: string;
}

export interface SprintTask {
  id: string;
  sprintLabel: string;
  title: string;
  completed: boolean;
  artifactNotion: string;
  artifactDocs: string;
  artifactDrive: string;
}

export interface AcademicActivity {
  id: string;
  name: string;
  type: AcademicActivityType;
  status: AcademicActivityStatus;
  result: string;
}

export interface Project {
  id: string;
  title: string;
  role: string;
  description: string;
  status: ProjectStatus;
  impactMetrics: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  status: BookStatus;
}

export interface Skill {
  id: string;
  name: string;
  status: SkillStatus;
  notes: string;
  /** Группа навыка (см. default-skills); у своих навыков — «Другие» */
  group?: string;
  /** Навык программы TODAY Scholars (метка TS) */
  program?: boolean;
  /** Самооценка 1–5: первая и вторая оценка за год */
  self1?: number | null;
  self2?: number | null;
  /** Оценка ментора 1–5 (ученик не меняет) */
  mentor1?: number | null;
  mentor2?: number | null;
  /** Доказательство: эссе, проект, возможность */
  proof?: string;
}

export interface MonthlyFocus {
  id: string;
  month: string;
  title: string;
  description: string;
  achieved?: boolean;
}

export interface GrowthZone {
  id: string;
  text: string;
}

export interface MonthlyProgressReview {
  id: string;
  /** Собран автоматически 1-го числа — ментору стоит проверить и дописать комментарий */
  autoDraft?: boolean;
  /** Например: «Сентябрь 2026» */
  monthYear: string;
  individualSessionsAttended: number | null;
  groupSessionsAttended: number | null;
  homeworkCompletion: number;
  personalFocus: string;
  personalProgressNotes: string;
  academicStatus: string;
  problemSubjectsProgress: string;
  academicSkills: string;
  mainProjectProgress: string;
  parallelActivities: string;
  highlights: string;
  growthAreas: string;
  mentorFeedback: string;
  studentReflection: string;
}

export type VisionProjectStage =
  | "Idea"
  | "In Progress"
  | "Testing"
  | "Completed";

export type SoftSkillStage = "starting" | "practicing" | "mastered";

export type ExtracurricularStatus = "Planned" | "Active" | "Achieved";

export type FutureGoalStatus = "Planned" | "In Progress" | "Done";

export interface VisionExamTarget {
  id: string;
  name: string;
  targetScore: string;
  deadline: string;
}

export interface VisionProjectGoal {
  id: string;
  title: string;
  description: string;
  stage: VisionProjectStage;
  progress: number;
  deliverable: string;
}

export interface VisionSoftSkillGoal {
  id: string;
  name: string;
  stage: SoftSkillStage;
  rating: number;
}

export interface VisionExtracurricularGoal {
  id: string;
  goal: string;
  plannedDate: string;
  status: ExtracurricularStatus;
}

export interface VisionFutureGoal {
  id: string;
  text: string;
  status: FutureGoalStatus;
}

export interface VisionMap {
  academicYear: string;
  yearlyFocus: string;
  targetGpa: number | null;
  examTargets: VisionExamTarget[];
  projects: VisionProjectGoal[];
  softSkills: VisionSoftSkillGoal[];
  extracurriculars: VisionExtracurricularGoal[];
  /** Future Review: до 5 академических целей на год */
  futureAcademicGoals: VisionFutureGoal[];
  /** Future Review: до 5 остальных целей на год */
  futureOtherGoals: VisionFutureGoal[];
}

export interface StudentProfile {
  id: string;
  firstName: string;
  lastName: string;
  className: string;
  school: string;
  educationSystem: EducationSystem;
  termSystem: TermSystem;
  status: StudentStatus;
  pausedAt: string | null;
  /** Закреплён первым в списках */
  pinned: boolean;
  /** Пробный (вымышленный) ученик для показа родителям — ни в каких списках его нет */
  isDemo?: boolean;
  /** Сколько возможностей ученик может держать в работе одновременно (по умолчанию 5) */
  opportunityLimit?: number;
  /** Неделя индивидуальной встречи (чётность недели), null — не задана */
  indParity: 0 | 1 | null;
  avatarUrl?: string;
  email: string;
  parentAccessToken: string;
  mentorNote: string;
  mentorSummary: MentorSummary;
  attendanceScore: number;
  assignmentsScore: number;
  gpa: GpaRecord;
  testScores: TestScores;
  sprintTasks: SprintTask[];
  academicActivities: AcademicActivity[];
  projects: Project[];
  books: Book[];
  skills: Skill[];
  growthZones: GrowthZone[];
  monthlyFocuses: MonthlyFocus[];
  monthlyProgressReviews: MonthlyProgressReview[];
  visionMap: VisionMap;
  /** Профессия: направления, история выбора, входные тесты */
  career: Career;
  /** Activities и Honors — подгружаются вместе с карточкой (родителю — только подтверждённые) */
  portfolio?: PortfolioItem[];
}

export type CareerConfidence = "sure" | "think";

export interface CareerDirection {
  id: string;
  /** id направления из каталога (career-catalog) или "" для своего */
  cluster: string;
  clusterName: string;
  specialty: string;
  confidence: CareerConfidence;
  /** pending — ученик предложил, ментор ещё не подтвердил */
  status: "pending" | "approved";
  proposedAt: string;
}

export interface CareerHistoryEntry {
  /** «II четв · 2026–27» */
  term: string;
  labels: string[];
  at: string;
}

export interface CareerEntrance {
  date: string;
  mbti: string;
  /** Баллы шкал Holland 0–100 */
  holland: Partial<Record<"R" | "I" | "A" | "S" | "E" | "C", number>>;
  values: string[];
  comment: string;
}

export interface Career {
  directions: CareerDirection[];
  history: CareerHistoryEntry[];
  entrance: CareerEntrance | null;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentId?: string;
  /** Роли сотрудника (руководитель, ментор, SAT…); у ученика пусто */
  staffRoles?: string[];
  /** Ученик ходит на менторство (или ни на что не зачислен — все прежние ученики). Только SAT — false */
  hasMentoring?: boolean;
  /** Ученик сейчас учится на SAT */
  hasSat?: boolean;
  /** Временный пароль от ментора — попросить сменить при входе */
  mustChangePassword?: boolean;
}

export interface AuthAccount {
  id: string;
  fullName: string;
  email: string;
  password: string;
  role: Exclude<UserRole, "parent">;
  studentId?: string;
}

export interface StudentRegistrationInput {
  fullName: string;
  email: string;
  password: string;
  className: string;
  school: string;
  educationSystem: EducationSystem;
}

export interface DashboardPermissions {
  canEditHeader: boolean;
  canEditMentorNote: boolean;
  canEditAvatar: boolean;
  canEditMentorSummary: boolean;
  canEditGrowthZones: boolean;
  canEditScores: boolean;
  canEditGpa: boolean;
  canEditTestScores: boolean;
  canEditAcademicActivities: boolean;
  canEditProjects: boolean;
  canEditBooks: boolean;
  canEditSkills: boolean;
  canEditFocuses: boolean;
  canEditSprintMeta: boolean;
  canToggleSprintCompletion: boolean;
  canEditSprintArtifacts: boolean;
  canEditMonthlyProgress: boolean;
  canEditVisionMap: boolean;
  canDownloadPdf: boolean;
  canGenerateParentLink: boolean;
  isReadOnly: boolean;
}
