"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import type { AccessMode, StudentProfile } from "@/lib/types";
import { getDashboardPermissions } from "@/lib/permissions";
import { useStudents } from "@/context/StudentsContext";
import { STUDENT_TABS, type StudentTab } from "@/lib/student-tabs";
import { StudentTabsNav, useStudentTab } from "@/components/student/StudentTabs";
import { StudentVision } from "@/components/student/StudentVision";
import { ProfileHeader } from "@/components/ProfileHeader";
import { ScoreCircles } from "@/components/ScoreCircles";
import { TestScoresCard } from "@/components/TestScoresCard";
import { BooksTable } from "@/components/BooksTable";
import { SkillsBoard } from "@/components/SkillsBoard";
import { CambridgeCard } from "@/components/CambridgeCard";
import { CareerBlock } from "@/components/career/CareerBlock";
import { ActivitiesHonors } from "@/components/ActivitiesHonors";
import { PortfolioView } from "@/components/PortfolioView";
import { WorksBoard } from "@/components/works/WorksBoard";
import { StudentEssays } from "@/components/essays/StudentEssays";
import { ParentEssays } from "@/components/essays/ParentEssays";
import { MeetingsJournal } from "@/components/MeetingsJournal";
import { MeetingBrief } from "@/components/MeetingBrief";
import { GoalsBlock } from "@/components/GoalsBlock";
import { StudentOverview } from "@/components/StudentOverview";
import { TermGradesChart } from "@/components/TermGradesChart";
import { HomeworkBlock } from "@/components/homework/HomeworkBlock";
import { ParentHomework } from "@/components/homework/ParentHomework";
import { ParentPlanSection } from "@/components/ParentPlanSection";
import { OpportunityLimitControl } from "@/components/OpportunityLimitControl";
import { PrivateNotes } from "@/components/PrivateNotes";
import { DemoNote } from "@/components/DemoNote";
import { ParentAccessLinkButton } from "@/components/ParentAccessLinkButton";

interface StudentDashboardProps {
  studentId: string;
  accessMode: AccessMode;
  /** Родитель: карточка уже загружена по ссылке */
  student?: StudentProfile;
  parentToken?: string;
}

export function StudentDashboard(props: StudentDashboardProps) {
  // вкладка читается из адреса — на статичных страницах для этого нужен Suspense
  return (
    <Suspense fallback={<Notice>Загрузка профиля…</Notice>}>
      <DashboardLoader {...props} />
    </Suspense>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-light-gray bg-card p-8 text-center text-muted">{children}</div>;
}

function DashboardLoader({ studentId, accessMode, student: given, parentToken }: StudentDashboardProps) {
  const { getStudent, loading } = useStudents();
  const student = getStudent(studentId) ?? given;
  if (!student) return <Notice>{loading ? "Загрузка профиля…" : "Профиль ученика не найден."}</Notice>;
  return <DashboardTabs student={student} mode={accessMode} parentToken={parentToken} />;
}

function Block({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section id={id} className="min-w-0 scroll-mt-20 space-y-3">
      <div className="px-1">
        <h3 className="text-lg font-semibold text-navy">{title}</h3>
        {hint ? <p className="mt-0.5 text-sm text-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function DashboardTabs({ student, mode, parentToken }: { student: StudentProfile; mode: AccessMode; parentToken?: string }) {
  const { updateStudent, refreshStudents } = useStudents();
  const perms = getDashboardPermissions(mode);
  const allowed = STUDENT_TABS.map((t) => t.id).filter((id) => (id === "notes" ? mode === "admin" : id !== "reports" || mode !== "student"));
  const tab = useStudentTab(allowed);
  // открытые вкладки остаются в памяти: недописанный текст не пропадает при переключении
  const [visited, setVisited] = useState<StudentTab[]>([tab]);
  if (!visited.includes(tab)) setVisited([...visited, tab]);

  const patch = (p: Partial<StudentProfile>) => {
    void updateStudent(student.id, p).catch(() => undefined);
  };
  const token = parentToken ?? student.parentAccessToken;

  const marks =
    mode === "admin"
      ? {
          future: student.career.directions.filter((d) => d.status === "pending").length,
          portfolio: (student.portfolio ?? []).filter((i) => i.status === "pending").length,
        }
      : undefined;

  const panels: Record<StudentTab, () => ReactNode> = {
    overview: () => (
      <>
        <div id="sec-profile" className="scroll-mt-20 space-y-5">
          <ProfileHeader
            student={student}
            editable={perms.canEditHeader}
            canEditMentorNote={perms.canEditMentorNote}
            showMentorNote={mode !== "student"}
            onChange={perms.canEditHeader || perms.canEditMentorNote ? patch : undefined}
            onAvatarChange={perms.canEditAvatar ? (avatarUrl) => patch({ avatarUrl }) : undefined}
          />
          <ScoreCircles student={student} useTermGrades={mode !== "parent"} />
        </div>
        {mode === "admin" ? <MeetingBrief studentId={student.id} className={student.className} /> : null}
        <StudentOverview student={student} mode={mode} parentToken={mode === "parent" ? token : undefined} />
        {mode === "parent" ? <ParentHomework token={token} /> : <HomeworkBlock studentId={student.id} mode={mode} />}
        <div id="sec-goals" className="scroll-mt-20">
          <GoalsBlock studentId={student.id} mode={mode} parentToken={mode === "parent" ? token : undefined} />
        </div>
        {mode === "parent" ? <ParentPlanSection className={student.className} /> : null}
        {mode === "admin" ? (
          <>
            <OpportunityLimitControl studentId={student.id} limit={student.opportunityLimit} onChange={(opportunityLimit) => patch({ opportunityLimit })} />
            {perms.canGenerateParentLink ? <ParentAccessLinkButton studentId={student.id} /> : null}
          </>
        ) : null}
      </>
    ),
    meetings: () => (
      <div id="sec-journal" className="scroll-mt-20">
        <MeetingsJournal
          studentId={student.id}
          mode={mode}
          parentToken={mode === "parent" ? token : undefined}
          studentName={`${student.lastName} ${student.firstName}`.trim()}
          onScoresChanged={mode === "parent" ? undefined : () => void refreshStudents()}
        />
      </div>
    ),
    study: () => (
      <>
        <div id="sec-academic" className="scroll-mt-20 space-y-5">
          <TermGradesChart
            student={student}
            mode={mode}
            parentToken={mode === "parent" ? token : undefined}
            onTermSystemChange={perms.canEditGpa ? (termSystem) => patch({ termSystem }) : undefined}
          />
          <CambridgeCard
            scores={student.testScores}
            editable={perms.canEditTestScores}
            onChange={perms.canEditTestScores ? (testScores) => patch({ testScores }) : undefined}
          />
          <TestScoresCard
            scores={student.testScores}
            editable={perms.canEditTestScores}
            onChange={perms.canEditTestScores ? (testScores) => patch({ testScores }) : undefined}
          />
        </div>
        <Block id="sec-books" title="Книги" hint="Список чтения, отзывы и книжный рейтинг">
          <BooksTable
            books={student.books}
            studentId={student.id}
            mode={mode}
            parentToken={token}
            editable={perms.canEditBooks}
            onChange={perms.canEditBooks ? (books) => patch({ books }) : undefined}
          />
        </Block>
      </>
    ),
    future: () => (
      <>
        <div id="sec-career" className="scroll-mt-20">
          <CareerBlock student={student} mode={mode} onChange={mode === "parent" ? undefined : (career) => patch({ career })} />
        </div>
        <Block id="sec-skills" title="Навыки">
          <SkillsBoard skills={student.skills} mode={mode} onChange={perms.canEditSkills ? (skills) => patch({ skills }) : undefined} />
        </Block>
        <StudentVision student={student} mode={mode} onChange={patch} />
      </>
    ),
    portfolio: () => (
      <>
        <PortfolioView student={student} mode={mode} parentToken={mode === "parent" ? token : undefined} />
        <div id="sec-activities" className="scroll-mt-20 print:hidden">
          <ActivitiesHonors
            studentId={student.id}
            mode={mode}
            parentToken={token}
            onChanged={mode === "parent" ? undefined : () => void refreshStudents()}
          />
        </div>
        <div id="sec-works" className="scroll-mt-20 print:hidden">
          <WorksBoard studentId={student.id} mode={mode} parentToken={mode === "parent" ? token : undefined} />
        </div>
      </>
    ),
    essays: () =>
      mode === "student" ? (
        <Block id="essays" title="100 тем — сколько вы уже сдали" hint="Выберите тему, напишите 250–300 слов и сдайте на проверку. Если вернут на доработку — исправьте и сдайте новую версию.">
          <StudentEssays studentId={student.id} />
        </Block>
      ) : (
        <>
          {mode === "admin" ? (
            <p className="text-sm text-muted">
              Здесь — проверенные эссе, как их видит родитель. Проверять новые —{" "}
              <Link href="/admin/essays" className="text-gold hover:underline">
                в разделе «Эссе»
              </Link>
              .
            </p>
          ) : null}
          <ParentEssays token={token} />
        </>
      ),
    reports: () => <ReportsTab base={mode === "parent" ? `/parent/${token}` : `/admin/students/${student.id}`} monthHref={`/parent/${token}/month`} />,
    notes: () => <PrivateNotes studentId={student.id} />,
  };

  return (
    <div className="min-w-0 space-y-5">
      <DemoNote student={student} />
      {/* на «Обзоре» имя уже есть в шапке профиля */}
      <div className={`flex-wrap items-baseline gap-x-3 print:hidden ${tab === "overview" ? "hidden" : "flex"}`}>
        <h2 className="text-2xl font-light tracking-tight text-navy sm:text-3xl">
          {student.lastName} {student.firstName}
        </h2>
        <p className="text-sm text-muted">{[student.className && `${student.className} класс`, student.school].filter(Boolean).join(" · ")}</p>
      </div>

      {mode === "admin" && student.status === "paused" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm text-navy sm:flex-row sm:items-center sm:justify-between">
          <span>
            Ученик на паузе
            {student.pausedAt ? ` с ${new Date(student.pausedAt).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}` : ""}. Он скрыт из реестра и «Что требует внимания», данные сохранены.
          </span>
          <button
            type="button"
            onClick={() => patch({ status: "active", pausedAt: null })}
            className="self-start rounded-full border border-gold/50 px-4 py-1.5 text-gold transition hover:bg-gold/10 sm:self-auto"
          >
            Вернуть в активные
          </button>
        </div>
      ) : null}

      <StudentTabsNav tab={tab} allowed={allowed} marks={marks} />

      {allowed
        .filter((id) => id === tab || visited.includes(id))
        .map((id) => (
          <div key={id} hidden={id !== tab} className={id === tab ? "min-w-0 space-y-6" : undefined}>
            {panels[id]()}
          </div>
        ))}
    </div>
  );
}

function ReportsTab({ base, monthHref }: { base: string; monthHref: string }) {
  const items = [
    { href: monthHref, title: "Итоги месяца", text: "Посещаемость, домашка, эссе и главное за месяц — собирается само." },
    { href: `${base}/monthly`, title: "Monthly Progress Review", text: "Ежемесячный обзор прогресса, который заполняет ментор." },
    { href: `${base}/profile`, title: "Student Profile", text: "Полный паспорт ученика за период менторства, можно скачать PDF." },
  ];
  return (
    <ul className="grid gap-3 md:grid-cols-3">
      {items.map((i) => (
        <li key={i.href}>
          <Link href={i.href} className="sp-glass flex h-full flex-col gap-2 rounded-3xl border px-5 py-5 transition hover:border-gold/60">
            <span className="text-lg font-semibold text-navy">{i.title}</span>
            <span className="text-sm text-muted">{i.text}</span>
            <span className="mt-auto pt-1 text-sm font-medium text-gold">Открыть →</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
