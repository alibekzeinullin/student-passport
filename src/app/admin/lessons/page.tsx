import { LessonsView } from "@/components/sat/LessonsView";

/** Расписание SAT: только неделя и занятия. Уведомления — на «Главной» (/admin/home). */
export default function LessonsPage() {
  return <LessonsView mode="schedule" />;
}
