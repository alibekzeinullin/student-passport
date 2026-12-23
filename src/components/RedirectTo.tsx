"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Старый адрес → новое место (вкладка карточки). */
export function RedirectTo({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => router.replace(href), [router, href]);
  return <p className="px-4 py-16 text-center text-muted">Открываю…</p>;
}
