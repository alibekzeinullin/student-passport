"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

/** PDF.js — просмотр PDF прямо на странице (в т.ч. на телефоне). Загружается, только когда нужен. */
async function lib() {
  // legacy-сборка: работает и на старых телефонах
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  }
  return pdfjs;
}

export async function openPdf(blob: Blob): Promise<PDFDocumentProxy> {
  const pdfjs = await lib();
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
}

export async function pdfPageCount(blob: Blob): Promise<number> {
  const doc = await openPdf(blob);
  const n = doc.numPages;
  await doc.loadingTask.destroy();
  return n;
}
