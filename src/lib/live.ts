"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";

let seq = 0;

/**
 * Живое обновление: когда кто-то меняет данные в этих таблицах (учитель добавил урок, открыл тест…),
 * страница сама перезагружает данные — без F5. Изменения приходят через Supabase Realtime (видны только
 * строки, которые пользователю и так доступны). Плюс подстраховка: обновление при возврате на вкладку
 * и раз в 5 минут, если вкладка открыта.
 */
export function useLive(tables: string[], reload: () => void, opts: { debounceMs?: number; enabled?: boolean } = {}) {
  const { debounceMs = 800, enabled = true } = opts;
  const cb = useRef(reload);
  useEffect(() => {
    cb.current = reload;
  }, [reload]);
  const key = tables.join(",");

  useEffect(() => {
    if (!enabled || !key) return;
    let timer: number | undefined;
    const fire = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => cb.current(), debounceMs);
    };

    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null = null;
    try {
      const supabase = createClient();
      channel = supabase.channel(`live-${key}-${++seq}`);
      for (const table of key.split(",")) {
        channel.on("postgres_changes", { event: "*", schema: "public", table }, fire);
      }
      channel.subscribe();
    } catch {
      channel = null; // без Realtime остаётся обновление по возвращению на вкладку
    }

    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 30_000) fire();
    };
    document.addEventListener("visibilitychange", onVis);
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") fire();
    }, 5 * 60_000);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
      if (channel) void createClient().removeChannel(channel);
    };
  }, [key, debounceMs, enabled]);
}
