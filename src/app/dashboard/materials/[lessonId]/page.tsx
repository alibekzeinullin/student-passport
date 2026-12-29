"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/context/AuthContext";
import { useSatTheme } from "@/lib/sat-theme";
import { FileViewer } from "@/components/materials/FileViewer";
import { MaterialHomework } from "@/components/materials/MaterialHomework";
import { FILE_LABEL, loadMyMaterials, SUBJECT_LABEL, type MyMaterial } from "@/lib/materials";
import { SAT_COLORS } from "@/lib/sat-colors";

export default function StudentLessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = use(params);
  useSatTheme(true);
  return (
    <RequireAuth role="student">
      <Suspense>
        <Lesson lessonId={lessonId} />
      </Suspense>
    </RequireAuth>
  );
}

function Lesson({ lessonId }: { lessonId: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const wanted = useSearchParams().get("file");
  const [m, setM] = useState<MyMaterial | null | undefined>(undefined);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user?.studentId) return;
    let cancelled = false;
    loadMyMaterials()
      .then((d) => !cancelled && setM(d.items.find((x) => x.lesson_id === lessonId) ?? null))
      .catch((err) => !cancelled && setError((err as Error).message));
    return () => {
      cancelled = true;
    };
  }, [user?.studentId, lessonId]);

  const file = m?.files.find((f) => f.id === wanted) ?? m?.files[0];
  return (
    <div className="sp-rise mx-auto w-full min-w-0 max-w-[1920px] space-y-4 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      <Link href="/dashboard/materials" className="text-sm text-muted hover:text-navy">
        ← Все материалы
      </Link>
      {error ? <p className="text-sm text-burgundy">{error}</p> : null}
      {m === undefined && !error ? <p className="text-muted">Загрузка…</p> : null}
      {m === null ? <p className="sp-glass rounded-3xl border px-5 py-5 text-navy">Этот урок пока закрыт. Он появится в «Материалах», когда начнётся занятие.</p> : null}
      {m ? (
        <>
          <div>
            <p className="text-sm font-semibold" style={{ color: SAT_COLORS[m.subject] }}>
              {SUBJECT_LABEL[m.subject]} · {new Date(`${m.date}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}
            </p>
            <h2 className="break-words text-2xl font-light text-navy sm:text-3xl">{m.topic || "Урок"}</h2>
          </div>
          {m.files.length > 1 ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Файлы урока">
              {m.files.map((f) => {
                const same = m.files.filter((x) => x.kind === f.kind);
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={f.id === file?.id}
                    onClick={() => router.replace(`/dashboard/materials/${lessonId}?file=${f.id}`, { scroll: false })}
                    className={`min-h-11 rounded-full border px-4 text-sm ${f.id === file?.id ? "border-gold bg-gold font-semibold text-gold-ink" : "border-navy/15 text-navy hover:border-gold"}`}
                  >
                    {FILE_LABEL[f.kind]}
                    {same.length > 1 ? ` ${same.indexOf(f) + 1}` : ""}
                  </button>
                );
              })}
            </div>
          ) : null}
          {file ? (
            <section className="rounded-3xl border border-navy/10 bg-white p-3 sm:p-5" aria-label={FILE_LABEL[file.kind]}>
              <FileViewer key={file.id} path={file.path} mime={file.mime} title={FILE_LABEL[file.kind]} />
            </section>
          ) : (
            <p className="text-sm text-muted">Файлов к уроку нет.</p>
          )}
          {m.homework ? (
            <div className="overflow-hidden rounded-2xl border border-navy/10 bg-white">
              <MaterialHomework hw={m.homework} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
