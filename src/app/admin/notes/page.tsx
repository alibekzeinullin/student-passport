import { RequireAuth } from "@/components/RequireAuth";
import { PrivateNotes } from "@/components/PrivateNotes";

/** Все личные заметки ментора — по всем ученикам сразу. */
export default function NotesPage() {
  return (
    <RequireAuth role="admin">
      <div className="sp-rise mx-auto w-full min-w-0 max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-gold">Личное</p>
          <h2 className="mt-1 text-3xl font-light tracking-tight text-navy sm:text-4xl">Мои заметки</h2>
        </div>
        <PrivateNotes />
      </div>
    </RequireAuth>
  );
}
