"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { splitFullName } from "@/lib/supabase/mappers";
import { loginToEmail } from "@/lib/accounts";
import { clearCache } from "@/lib/cache";
import { clearDrafts } from "@/lib/draft";
import { getPreview, startPreview, stopPreview, type PreviewState } from "@/lib/preview";
import type { DbProfile } from "@/lib/supabase/database.types";
import type {
  AuthUser,
  StudentRegistrationInput,
} from "@/lib/types";

interface AuthResult {
  ok: boolean;
  user?: AuthUser;
  error?: string;
}

interface AuthContextValue {
  /** В предпросмотре — ученик, которого смотрит сотрудник (только чтение) */
  user: AuthUser | null;
  /** Сам вошедший сотрудник (в предпросмотре отличается от user) */
  realUser: AuthUser | null;
  preview: PreviewState | null;
  enterPreview: (state: PreviewState) => void;
  exitPreview: () => string;
  loading: boolean;
  loginWithCredentials: (
    email: string,
    password: string,
  ) => Promise<AuthResult>;
  registerStudent: (input: StudentRegistrationInput) => Promise<AuthResult>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const AUTH_CACHE_KEY = "sp-auth-user";

/** Пользователь из прошлого визита — чтобы показать страницу сразу, пока данные обновляются в фоне. */
function readCachedUser(userId: string): AuthUser | null {
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as AuthUser;
    return u.id === userId ? u : null;
  } catch {
    return null;
  }
}

function writeCachedUser(u: AuthUser | null) {
  try {
    if (u) localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(u));
    else localStorage.removeItem(AUTH_CACHE_KEY);
  } catch {
    /* без кэша */
  }
}

/** Сессия из браузера — без запроса к серверу (токен всё равно проверяет база при каждом запросе). */
async function sessionUser() {
  const { data, error } = await createClient().auth.getSession();
  // Токен не продлился из-за связи — это не выход из аккаунта
  if (!data.session && error?.name === "AuthRetryableFetchError") throw error;
  return data.session?.user ?? null;
}

let inflight: Promise<AuthUser | null> | null = null;

/** Возврат на вкладку Supabase тоже считает входом — чаще этого профиль не перезапрашиваем. */
const REFRESH_EVERY_MS = 5 * 60_000;
const RETRY_DELAYS_MS = [1500, 4000];

/** Один запрос на всех: при старте его могут вызвать сразу несколько мест. null — не вошёл, ошибка — нет связи. */
function loadAuthUser(): Promise<AuthUser | null> {
  inflight ??= loadAuthUserRaw().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function loadAuthUserRaw(): Promise<AuthUser | null> {
  if (!isSupabaseConfigured()) return null;

  const supabase = createClient();
  const user = await sessionUser();
  if (!user) return null;

  // профиль и роли — параллельно (у ученика ролей просто нет)
  const [{ data: profile, error }, { data: roles }] = await Promise.all([
    // x-no-preview: сам вошедший пользователь грузится всегда как есть, даже в предпросмотре
    supabase.from("profiles").select("id, role, full_name, student_id").eq("id", user.id).setHeader("x-no-preview", "1").maybeSingle(),
    supabase.from("staff_roles").select("role").eq("user_id", user.id).setHeader("x-no-preview", "1"),
  ]);

  if (error) throw error;
  if (!profile) return null;

  const typed = profile as DbProfile;
  const staffRoles = typed.role !== "student" ? ((roles as { role: string }[] | null) ?? []).map((r) => r.role).sort() : [];
  let hasMentoring = true;
  let hasSat = false;
  if (typed.role === "student" && typed.student_id) {
    // Таблица зачислений появляется с migration-sat-1.sql; без неё — все ученики менторские
    const { data: enr, error: enrErr } = await supabase
      .from("enrollments")
      .select("course_id, ends_on")
      .eq("student_id", typed.student_id)
      .setHeader("x-no-preview", "1");
    // Были зачисления — менторство только при активном зачислении на него (ушедшим со всех курсов — нет)
    if (!enrErr && enr && enr.length > 0) {
      hasMentoring = (enr as { course_id: string; ends_on: string | null }[]).some((e) => e.course_id === "mentoring" && !e.ends_on);
      hasSat = (enr as { course_id: string; ends_on: string | null }[]).some((e) => e.course_id === "sat" && !e.ends_on);
    }
  }
  return {
    id: typed.id,
    name: typed.full_name || user.email || "User",
    email: user.email ?? "",
    role: typed.role,
    studentId: typed.student_id ?? undefined,
    staffRoles,
    hasMentoring,
    hasSat,
    mustChangePassword: Boolean(user.user_metadata?.must_change_password),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  // пока не прочитали, включён ли предпросмотр, страницы ждут — иначе успеют увести сотрудника из кабинета ученика
  const [previewReady, setPreviewReady] = useState(false);
  useEffect(() => {
    // после монтирования: на сервере sessionStorage нет
    void Promise.resolve().then(() => {
      setPreview(getPreview());
      setPreviewReady(true);
    });
  }, []);
  const enterPreview = useCallback((state: PreviewState) => {
    clearCache();
    startPreview(state);
    setPreview(state);
  }, []);
  // «Посмотреть как сотрудник»: профиль и роли этого сотрудника (запросы идут уже от его имени, только чтение)
  const [previewStaff, setPreviewStaff] = useState<AuthUser | null>(null);
  useEffect(() => {
    if (!preview || preview.kind !== "staff" || !preview.userId) return;
    let cancelled = false;
    const id = preview.userId;
    const supabase = createClient();
    void Promise.all([
      supabase.from("profiles").select("id, role, full_name, student_id").eq("id", id).maybeSingle(),
      supabase.from("staff_roles").select("role").eq("user_id", id),
    ]).then(([{ data: profile }, { data: roles }]) => {
      if (cancelled) return;
      const p = profile as DbProfile | null;
      setPreviewStaff(
        p
          ? {
              id,
              name: p.full_name || preview.name,
              email: "",
              role: p.role,
              staffRoles: ((roles as { role: string }[] | null) ?? []).map((r) => r.role).sort(),
              hasMentoring: true,
              mustChangePassword: false,
            }
          : null,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [preview]);

  // менторский ли ученик в предпросмотре — от этого зависят пункты меню
  const [previewMentoring, setPreviewMentoring] = useState(true);
  useEffect(() => {
    if (!preview || preview.kind === "staff") return;
    let cancelled = false;
    void createClient()
      .from("enrollments")
      .select("course_id, ends_on")
      .eq("student_id", preview.studentId)
      .then(({ data }) => {
        if (cancelled || !data || !data.length) return;
        setPreviewMentoring((data as { course_id: string; ends_on: string | null }[]).some((e) => e.course_id === "mentoring" && !e.ends_on));
      });
    return () => {
      cancelled = true;
    };
  }, [preview]);
  const exitPreview = useCallback(() => {
    clearCache();
    const was = stopPreview();
    setPreview(null);
    return was?.back ?? "/admin";
  }, []);

  const lastLoad = useRef<{ id: string; at: number } | null>(null);
  const refreshUser = useCallback(async () => {
    let next: AuthUser | null = null;
    for (let attempt = 0; ; attempt += 1) {
      try {
        next = await loadAuthUser();
        break;
      } catch (error) {
        console.error("Failed to load profile", error);
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay === undefined) {
          // Связи нет: оставляем того, кто уже вошёл, — страница работает на загруженных данных
          setLoading(false);
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, delay));
      }
    }
    lastLoad.current = next ? { id: next.id, at: Date.now() } : null;
    // Тот же пользователь — не создаём новый объект, чтобы страницы не перезагружались
    setUser((prev) => {
      if (
        prev &&
        next &&
        prev.id === next.id &&
        prev.role === next.role &&
        prev.studentId === next.studentId &&
        prev.name === next.name &&
        prev.hasMentoring === next.hasMentoring &&
        (prev.staffRoles ?? []).join() === (next.staffRoles ?? []).join() &&
        prev.mustChangePassword === next.mustChangePassword
      ) {
        return prev;
      }
      return next;
    });
    writeCachedUser(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }

    // Повторный визит: показываем страницу сразу по сохранённому пользователю, а свежие данные подтягиваем в фоне
    void sessionUser().then((u) => {
      const cached = u ? readCachedUser(u.id) : null;
      if (cached) {
        setUser((prev) => prev ?? cached);
        setLoading(false);
      }
    });
    void refreshUser();

    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Обновление токена и первичная сессия не меняют пользователя
      if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") return;
      if (event === "SIGNED_OUT") {
        clearCache();
        writeCachedUser(null);
        lastLoad.current = null;
        setUser(null);
        return;
      }
      if (event === "SIGNED_IN") {
        // вход уже грузит профиль сам или он только что загружен
        const last = lastLoad.current;
        if (inflight || (last && last.id === session?.user.id && Date.now() - last.at < REFRESH_EVERY_MS)) return;
      }
      void refreshUser();
    });

    return () => subscription.unsubscribe();
  }, [refreshUser]);

  const loginWithCredentials = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!isSupabaseConfigured()) {
        return {
          ok: false,
          error:
            "Supabase не настроен. В Vercel → Settings → Environment Variables укажите реальные NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_ANON_KEY из .env.local, затем Redeploy.",
        };
      }

      const normalizedEmail = loginToEmail(email);
      if (!normalizedEmail || !password) {
        return { ok: false, error: "Введите email и пароль" };
      }

      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes("invalid login credentials")) {
          return {
            ok: false,
            error:
              "Неверный логин или пароль. Если забыли пароль — попросите ментора сбросить его.",
          };
        }
        if (msg.includes("email not confirmed")) {
          return {
            ok: false,
            error:
              "Email не подтверждён. В Supabase выключите Confirm email (Authentication → Providers → Email) или подтвердите пользователя в Authentication → Users.",
          };
        }
        return { ok: false, error: error.message };
      }

      let next: AuthUser | null;
      try {
        next = await loadAuthUser();
      } catch {
        return { ok: false, error: "Связь прервалась. Проверьте интернет и попробуйте ещё раз." };
      }
      if (!next) {
        return {
          ok: false,
          error: "Вход выполнен, но профиль не найден. Проверьте schema.sql",
        };
      }

      setUser(next);
      writeCachedUser(next);
      return { ok: true, user: next };
    },
    [],
  );

  const registerStudent = useCallback(
    async (input: StudentRegistrationInput): Promise<AuthResult> => {
      if (!isSupabaseConfigured()) {
        return {
          ok: false,
          error:
            "Supabase не настроен. В Vercel → Settings → Environment Variables укажите реальные ключи из .env.local, затем Redeploy.",
        };
      }

      const fullName = input.fullName.trim();
      const email = input.email.trim().toLowerCase();
      const password = input.password.trim();
      const className = input.className.trim();
      const school = input.school.trim();

      if (!fullName || !email || !password || !className || !school) {
        return { ok: false, error: "Заполните все обязательные поля" };
      }
      if (password.length < 6) {
        return { ok: false, error: "Пароль должен быть минимум 6 символов" };
      }

      const { firstName, lastName } = splitFullName(fullName);
      const supabase = createClient();

      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            role: "student",
            full_name: fullName,
            first_name: firstName,
            last_name: lastName,
            class_name: className,
            school,
            education_system: input.educationSystem,
          },
        },
      });

      if (error) {
        return { ok: false, error: error.message };
      }

      // Если confirm email выключен — сессия уже есть.
      // Если включён — попробуем сразу войти.
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        const login = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (login.error) {
          return {
            ok: false,
            error:
              "Аккаунт создан, но войти нельзя: в Supabase включено подтверждение email. Откройте Authentication → Providers → Email → выключите Confirm email. Потом войдите тем же email и паролем (вкладка «Вход»).",
          };
        }
      }

      // Триггер создаёт student+profile — небольшая пауза и повтор
      let next: AuthUser | null = null;
      for (let i = 0; i < 5; i += 1) {
        next = await loadAuthUser().catch(() => null);
        if (next?.studentId) break;
        await new Promise((r) => setTimeout(r, 300));
      }

      if (!next) {
        return {
          ok: false,
          error:
            "Аккаунт создан, но профиль не появился. Проверьте, что schema.sql выполнен.",
        };
      }

      setUser(next);
      return { ok: true, user: next };
    },
    [],
  );

  const logout = useCallback(async () => {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    clearCache();
    clearDrafts();
    stopPreview();
    setPreview(null);
    writeCachedUser(null);
    setUser(null);
  }, []);

  // предпросмотр только для сотрудников: кабинет показывается так, будто вошёл этот ученик
  const shown = useMemo<AuthUser | null>(
    () =>
      user && preview && user.role !== "student"
        ? preview.kind === "staff"
          ? previewStaff
          : { id: user.id, name: preview.name, email: "", role: "student", studentId: preview.studentId, staffRoles: [], hasMentoring: previewMentoring, mustChangePassword: false }
        : user,
    [user, preview, previewMentoring, previewStaff],
  );

  const value = useMemo(
    () => ({
      user: shown,
      realUser: user,
      preview: user && user.role !== "student" ? preview : null,
      enterPreview,
      exitPreview,
      // в предпросмотре сотрудника ждём, пока загрузится его профиль
      loading: loading || !previewReady || Boolean(user && preview?.kind === "staff" && user.role !== "student" && !previewStaff),
      loginWithCredentials,
      registerStudent,
      logout,
      refreshUser,
    }),
    [shown, user, preview, previewStaff, enterPreview, exitPreview, loading, previewReady, loginWithCredentials, registerStudent, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
