import Link from "next/link";
import { fmtDeadline } from "@/lib/hw-site";
import type { MyMaterialHomework } from "@/lib/materials";

/** Низ карточки урока у ученика: решить домашку, срок или результат и ошибки */
export function MaterialHomework({ hw }: { hw: MyMaterialHomework }) {
  const over = hw.closes_at ? new Date(hw.closes_at) < new Date() : false;
  const pct = hw.score !== null && hw.max ? Math.round((100 * Number(hw.score)) / Number(hw.max)) : null;
  const done = pct !== null;
  const good = done && pct >= (hw.pass_pct ?? 0);
  const href = `/dashboard/homework/${hw.assignment_id}`;
  return (
    <div className={`flex flex-wrap items-center gap-3 px-4 py-3 ${done ? (good ? "bg-emerald-500/10" : "bg-gold/10") : over ? "bg-burgundy/[0.07]" : "bg-gold/[0.08]"}`}>
      <p className="min-w-[11rem] flex-1 text-sm text-navy">
        <span className="font-semibold">
          {done ? `Домашка сдана: ${Number(hw.score)} из ${Number(hw.max)} · ${pct}%` : over ? "Домашка не сдана" : `Домашка · заданий: ${hw.questions}`}
          {hw.late ? <span className="ml-2 rounded-full bg-burgundy/10 px-2 py-0.5 text-xs text-burgundy">поздно</span> : null}
        </span>
        <span className={`block text-xs ${!done ? "font-semibold text-burgundy" : "text-muted"}`}>
          {done
            ? hw.wrong === null
              ? `ответы откроются после ${fmtDeadline(hw.closes_at)}`
              : hw.wrong.length
                ? `ошибки в № ${hw.wrong.join(", ")}`
                : "без ошибок"
            : over
              ? `срок был ${fmtDeadline(hw.closes_at)}, сдать ещё можно`
              : `сдать до ${fmtDeadline(hw.closes_at)}`}
        </span>
      </p>
      {done ? (
        hw.wrong === null ? null : (
          <Link href={href} className="inline-flex min-h-11 items-center rounded-full border border-gold bg-white px-4 text-sm font-semibold text-gold">
            {hw.wrong.length ? "Мои ошибки" : "Посмотреть"}
          </Link>
        )
      ) : (
        <Link href={href} className="inline-flex min-h-11 items-center rounded-full bg-gold px-6 text-sm font-semibold text-gold-ink hover:opacity-90">
          {hw.in_progress ? "Продолжить" : "Решить"}
        </Link>
      )}
    </div>
  );
}
