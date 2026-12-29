"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { downloadMaterial } from "@/lib/materials";

/** Файл урока прямо на странице: презентация (альбомный PDF) листается по слайдам, документ — прокручивается, картинка — целиком. */
export function FileViewer({ path, mime, title }: { path: string; mime: string; title: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [slides, setSlides] = useState(false);
  const [img, setImg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    let url = "";
    void (async () => {
      try {
        const blob = await downloadMaterial(path);
        if (cancelled) return;
        if (mime.startsWith("image/")) {
          url = URL.createObjectURL(blob);
          setImg(url);
          return;
        }
        const { openPdf } = await import("@/lib/pdf-view");
        opened = await openPdf(blob);
        const vp = (await opened.getPage(1)).getViewport({ scale: 1 });
        if (cancelled) return void opened.loadingTask.destroy();
        setSlides(vp.width > vp.height);
        setDoc(opened);
      } catch (err) {
        if (!cancelled) setError((err as Error).message || "Не получилось открыть файл");
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      void opened?.loadingTask.destroy();
    };
  }, [path, mime]);

  if (error) return <p className="rounded-2xl border border-burgundy/40 bg-burgundy/10 px-4 py-3 text-sm text-burgundy">{error}</p>;
  if (img) {
    // eslint-disable-next-line @next/next/no-img-element -- файл из закрытого хранилища, blob
    return <img src={img} alt={title} className="mx-auto block max-w-full rounded-xl" />;
  }
  if (!doc) return <p className="py-16 text-center text-muted">Открываю файл…</p>;
  return slides ? <Slides doc={doc} title={title} /> : <Pages doc={doc} title={title} />;
}

function Slides({ doc, title }: { doc: PDFDocumentProxy; title: string }) {
  const [n, setN] = useState(1);
  const total = doc.numPages;
  const box = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const go = (d: number) => setN((x) => Math.max(1, Math.min(total, x + d)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") setN((x) => Math.min(total, x + 1));
      if (e.key === "ArrowLeft" || e.key === "PageUp") setN((x) => Math.max(1, x - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [total]);
  const btn = "min-h-11 rounded-full border border-navy/15 px-4 text-sm text-navy hover:border-gold disabled:opacity-40";
  return (
    <div ref={box} className="flex flex-col justify-center gap-3 bg-white">
      <div
        onTouchStart={(e) => (touch.current = e.touches.length === 1 ? e.touches[0].clientX : null)}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
      >
        <PageCanvas doc={doc} n={n} label={`${title}: слайд ${n} из ${total}`} fitHeight />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pb-1">
        <button type="button" onClick={() => go(-1)} disabled={n === 1} className={btn} aria-label="Предыдущий слайд">
          ← <span className="hidden sm:inline">Назад</span>
        </button>
        <span className="text-sm tabular-nums text-navy" role="status">
          {n} из {total}
        </span>
        <button type="button" onClick={() => go(1)} disabled={n === total} className={btn} aria-label="Следующий слайд">
          <span className="hidden sm:inline">Вперёд</span> →
        </button>
        <button type="button" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void box.current?.requestFullscreen?.())} className={`${btn} hidden sm:block`}>
          На весь экран
        </button>
      </div>
    </div>
  );
}

function Pages({ doc, title }: { doc: PDFDocumentProxy; title: string }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: doc.numPages }, (_, i) => (
        <LazyPage key={i} doc={doc} n={i + 1} label={`${title}: страница ${i + 1} из ${doc.numPages}`} />
      ))}
    </div>
  );
}

/** Страница рисуется, когда до неё долистали: длинный файл не грузит телефон */
function LazyPage({ doc, n, label }: { doc: PDFDocumentProxy; n: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(n <= 2);
  useEffect(() => {
    const el = ref.current;
    if (!el || show) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShow(true), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [show]);
  return (
    <div ref={ref} className="mx-auto max-w-4xl overflow-hidden rounded-xl border border-navy/10" style={show ? undefined : { aspectRatio: "210 / 297" }}>
      {show ? <PageCanvas doc={doc} n={n} label={label} /> : null}
    </div>
  );
}

function PageCanvas({ doc, n, label, fitHeight = false }: { doc: PDFDocumentProxy; n: number; label: string; fitHeight?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [ratio, setRatio] = useState(fitHeight ? 16 / 9 : 210 / 297);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!width) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      const page = await doc.getPage(n);
      const el = canvas.current;
      if (cancelled || !el) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.width / base.height);
      const vp = page.getViewport({ scale: (width / base.width) * Math.min(2, window.devicePixelRatio || 1) });
      // рисуем в стороне и показываем готовое — без мигания при листании
      const buf = document.createElement("canvas");
      buf.width = Math.round(vp.width);
      buf.height = Math.round(vp.height);
      task = page.render({ canvas: buf, viewport: vp });
      await task.promise;
      if (cancelled) return;
      el.width = buf.width;
      el.height = buf.height;
      el.getContext("2d")?.drawImage(buf, 0, 0);
      el.dataset.page = String(n);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, n, width]);

  return (
    <div className="mx-auto w-full" style={fitHeight ? { maxWidth: `calc(max(18rem, 100vh - 12rem) * ${ratio})` } : undefined}>
      <div ref={wrap} className="w-full" style={{ aspectRatio: ratio }}>
        <canvas ref={canvas} role="img" aria-label={label} className="block h-full w-full" />
      </div>
    </div>
  );
}
