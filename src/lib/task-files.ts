"use client";

import { createClient } from "@/lib/supabase/client";

/** Фото и скрины к задачам: закрытое хранилище `task-files`, доступ — как к самой задаче. */
export interface TaskFile {
  id: string;
  path: string;
  name: string;
  created_by: string | null;
}

const BUCKET = "task-files";
const MAX_SIDE = 2000;

/** Картинки из вставки (Ctrl+V), перетаскивания или выбора файла */
export function imagesFrom(list: FileList | File[] | null | undefined): File[] {
  return Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
}

/** Большое фото уменьшаем: быстрее открывается и не занимает место. Скрин остаётся чётким (до 2000 px). */
async function shrink(file: File): Promise<Blob> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`«${file.name}» не открывается. Нужна картинка PNG или JPG`);
  }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  if (k === 1 && file.size < 700_000 && /^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Не получилось обработать картинку"))), "image/jpeg", 0.88));
}

export async function addTaskFiles(taskId: string, files: File[]): Promise<void> {
  const supabase = createClient();
  for (const file of files) {
    const blob = await shrink(file);
    const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${taskId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
    if (error) throw new Error(`Фото не загрузилось: ${error.message}`);
    const { error: rowErr } = await supabase.from("staff_task_files").insert({ task_id: taskId, path, name: file.name || "скрин", size_bytes: blob.size });
    if (rowErr) {
      await supabase.storage.from(BUCKET).remove([path]);
      throw new Error(rowErr.message);
    }
  }
}

export async function removeTaskFile(file: TaskFile): Promise<void> {
  const supabase = createClient();
  // сначала файл: после удаления строки права на него уже не проверить
  await supabase.storage.from(BUCKET).remove([file.path]);
  const { error, count } = await supabase.from("staff_task_files").delete({ count: "exact" }).eq("id", file.id);
  if (error) throw new Error(error.message);
  if (!count) throw new Error("Удалить фото может тот, кто его прикрепил, или автор задачи");
}

/** Перед удалением задачи — её файлы */
export async function removeAllTaskFiles(files: TaskFile[]): Promise<void> {
  if (files.length) await createClient().storage.from(BUCKET).remove(files.map((f) => f.path));
}

export async function taskFileUrl(path: string): Promise<string> {
  const { data, error } = await createClient().storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error || !data) throw new Error("Не получилось открыть фото");
  return data.signedUrl;
}
