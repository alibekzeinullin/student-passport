"use client";

import { useCallback, useState } from "react";
import { useAuth } from "@/context/AuthContext";

/**
 * Черновики: что человек набрал или выбрал на странице, не пропадает, когда он уходит на другую страницу и возвращается.
 * Хранится в памяти вкладки и в sessionStorage (переживает обновление страницы); у каждого пользователя своё.
 * После отправки формы — forget(); при выходе из аккаунта всё стирается.
 */
const PREFIX = "sp-draft:";
const memory = new Map<string, unknown>();

function read<T>(key: string | null, initial: T): T {
  if (!key) return initial;
  if (memory.has(key)) return memory.get(key) as T;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw !== null) {
      const v = JSON.parse(raw) as T;
      memory.set(key, v);
      return v;
    }
  } catch {
    /* без черновика */
  }
  return initial;
}

function drop(key: string | null) {
  if (!key) return;
  memory.delete(key);
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* нечего удалять */
  }
}

function write<T>(key: string | null, value: T, initial: T) {
  if (!key) return;
  const json = JSON.stringify(value);
  if (json === JSON.stringify(initial)) return drop(key);
  memory.set(key, value);
  try {
    sessionStorage.setItem(key, json);
  } catch {
    // не поместилось (картинки теста) — останется в памяти вкладки
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* ничего */
    }
  }
}

export function clearDrafts() {
  memory.clear();
  try {
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith(PREFIX))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* ничего */
  }
}

/**
 * Как useState, только значение хранится под ключом. initial — что показать без черновика (например, данные из базы).
 * override — значение из ссылки: важнее черновика при открытии страницы.
 */
export function useDraft<T>(key: string, initial: T, override?: T): [T, (v: T | ((prev: T) => T)) => void, () => void] {
  const { user } = useAuth();
  const full = user ? `${PREFIX}${user.id}:${key}` : null;
  const start = (): { key: string | null; value: T } => {
    if (override !== undefined) {
      write(full, override, initial);
      return { key: full, value: override };
    }
    return { key: full, value: read(full, initial) };
  };
  const [state, setState] = useState(start);
  let current = state;
  if (state.key !== full) {
    // пользователь загрузился позже страницы — берём его черновик
    current = start();
    setState(current);
  }
  const set = useCallback(
    (v: T | ((prev: T) => T)) => {
      // от сохранённого, а не от экрана: ответ может прийти, когда страница уже закрыта
      const next = typeof v === "function" ? (v as (prev: T) => T)(read(full, initial)) : v;
      write(full, next, initial);
      setState({ key: full, value: next });
    },
    [full, initial],
  );
  const forget = useCallback(() => drop(full), [full]);
  return [current.value, set, forget];
}
