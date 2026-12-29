import { LessonsView } from "@/components/sat/LessonsView";

/** Главная SAT: мои задачи, «Требует внимания», неотмеченные занятия, заявки на доп. занятия. */
export default function SatHomePage() {
  return <LessonsView mode="home" />;
}
