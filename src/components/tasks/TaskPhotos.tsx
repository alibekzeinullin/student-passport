"use client";

import { useEffect, useRef, useState } from "react";
import { addTaskFiles, imagesFrom, removeTaskFile, taskFileUrl, type TaskFile } from "@/lib/task-files";

const ACCEPT = "image/png,image/jpeg,image/webp";

/** Кнопка «+ Фото или скрин»; вставка Ctrl+V ловится, пока блок на экране */
function AddPhotos({ onFiles, busy }: { onFiles: (f: File[]) => void; busy: boolean }) {
  const cb = useRef(onFiles);
  useEffect(() => {
    cb.current = busy ? () => undefined : onFiles;
  }, [onFiles, busy]);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = imagesFrom(e.clipboardData?.files);
      if (!files.length) return;
      e.preventDefault();
      cb.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
  return (
    <label
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const files = imagesFrom(e.dataTransfer.files);
        if (files.length && !busy) onFiles(files);
      }}
      className={`flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 rounded-xl border border-dashed border-navy/25 px-3 py-2 text-xs text-muted hover:border-gold ${busy ? "pointer-events-none opacity-60" : ""}`}
    >
      <span className="font-semibold text-gold">{busy ? "Загружаю…" : "+ Фото или скрин"}</span>
      <span className="hidden sm:inline">можно вставить Ctrl+V или перетащить</span>
      <input
        type="file"
        multiple
        accept={ACCEPT}
        className="sr-only"
        aria-label="Прикрепить фото"
        disabled={busy}
        onChange={(e) => {
          const files = imagesFrom(e.target.files);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Убрать фото ${name}`} className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-navy/15 bg-white text-sm text-burgundy shadow">
      ×
    </button>
  );
}

/** Новая задача: выбранные фото ждут, пока задачу создадут */
export function NewTaskPhotos({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  return (
    <div className="space-y-2">
      {files.length ? (
        <ul className="flex flex-wrap gap-3 pt-2">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`} className="relative">
              <LocalThumb file={f} />
              <RemoveButton name={f.name} onClick={() => onChange(files.filter((_, k) => k !== i))} />
            </li>
          ))}
        </ul>
      ) : null}
      <AddPhotos busy={false} onFiles={(x) => onChange([...files, ...x])} />
    </div>
  );
}

function LocalThumb({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(file);
    void Promise.resolve().then(() => setUrl(u));
    return () => URL.revokeObjectURL(u);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element -- локальный файл до загрузки
  return url ? <img src={url} alt={file.name} className="h-20 w-20 rounded-xl border border-navy/10 object-cover" /> : <span className="block h-20 w-20 rounded-xl bg-navy/5" />;
}

/** Открытая задача: фото, просмотр во весь экран, добавить и убрать */
export function TaskPhotos({ taskId, files, userId, isAuthor, onChanged }: { taskId: string; files: TaskFile[]; userId?: string; isAuthor: boolean; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<number | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await onChanged();
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2" role="group" aria-label="Фото к задаче">
      {files.length ? (
        <ul className="flex flex-wrap gap-3 pt-2">
          {files.map((f, i) => (
            <li key={f.id} className="relative">
              <button type="button" onClick={() => setView(i)} aria-label={`Открыть фото ${f.name}`} className="block">
                <RemoteImage path={f.path} alt={f.name} className="h-20 w-20 rounded-xl border border-navy/10 object-cover" />
              </button>
              {isAuthor || f.created_by === userId ? (
                <RemoveButton
                  name={f.name}
                  onClick={() => {
                    if (!busy && window.confirm("Убрать фото из задачи?")) void run(() => removeTaskFile(f));
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <AddPhotos busy={busy} onFiles={(x) => void run(() => addTaskFiles(taskId, x))} />
      {error ? <p className="text-xs text-burgundy" role="alert">{error}</p> : null}
      {view !== null && files[view] ? <Lightbox files={files} index={view} onIndex={setView} onClose={() => setView(null)} /> : null}
    </div>
  );
}

function RemoteImage({ path, alt, className }: { path: string; alt: string; className: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    taskFileUrl(path)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [path]);
  if (failed) return <span className={`${className} flex items-center justify-center bg-navy/5 text-[10px] text-muted`}>нет фото</span>;
  // eslint-disable-next-line @next/next/no-img-element -- временная ссылка закрытого хранилища
  return url ? <img src={url} alt={alt} className={className} /> : <span className={`${className} block bg-navy/5`} />;
}

function Lightbox({ files, index, onIndex, onClose }: { files: TaskFile[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const btn = "min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-[#1f2a3c]";
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && index < files.length - 1) onIndex(index + 1);
        if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      }}
      aria-label="Просмотр фото"
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/85 p-4 backdrop:bg-transparent"
    >
      <div className="pointer-events-none flex h-full flex-col items-center justify-center gap-3">
        <RemoteImage key={files[index].id} path={files[index].path} alt={files[index].name} className="pointer-events-auto max-h-[calc(100dvh-6rem)] min-h-20 min-w-20 max-w-full rounded-lg object-contain" />
        <div className="pointer-events-auto flex gap-2">
          {index > 0 ? (
            <button type="button" className={btn} onClick={() => onIndex(index - 1)} aria-label="Предыдущее фото">
              ←
            </button>
          ) : null}
          <button type="button" className={btn} onClick={() => ref.current?.close()}>
            Закрыть
          </button>
          {index < files.length - 1 ? (
            <button type="button" className={btn} onClick={() => onIndex(index + 1)} aria-label="Следующее фото">
              →
            </button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
