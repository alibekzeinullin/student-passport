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
import { useAuth } from "@/context/AuthContext";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  mapDbStudentToProfile,
  mapProfileToDbPatch,
} from "@/lib/supabase/mappers";
import type { DbStudent } from "@/lib/supabase/database.types";
import { loadPortfolio, loadPortfolioByParentToken, type PortfolioItem } from "@/lib/portfolio";
import type {
  AcademicActivity,
  Project,
  SprintTask,
  StudentProfile,
} from "@/lib/types";

interface StudentsContextValue {
  students: StudentProfile[];
  /** Пробный ученик для показа родителям; в students его у ментора нет */
  demoStudent: StudentProfile | null;
  loading: boolean;
  getStudent: (id: string) => StudentProfile | undefined;
  fetchStudentByToken: (token: string) => Promise<StudentProfile | null>;
  updateStudent: (id: string, patch: Partial<StudentProfile>) => Promise<void>;
  updateAcademicActivities: (
    studentId: string,
    academicActivities: AcademicActivity[],
  ) => Promise<void>;
  updateProjects: (studentId: string, projects: Project[]) => Promise<void>;
  updateSprintTasks: (
    studentId: string,
    sprintTasks: SprintTask[],
  ) => Promise<void>;
  regenerateParentToken: (studentId: string) => Promise<string>;
  deleteStudent: (studentId: string) => Promise<void>;
  refreshStudents: () => Promise<void>;
}

const StudentsContext = createContext<StudentsContextValue | null>(null);

export function StudentsProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [allStudents, setStudents] = useState<StudentProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const userId = user?.id;
  const userRole = user?.role;
  // во всех списках ментора — только настоящие ученики
  const students = useMemo(() => (userRole === "admin" ? allStudents.filter((s) => !s.isDemo) : allStudents), [allStudents, userRole]);
  const demoStudent = useMemo(() => allStudents.find((s) => s.isDemo) ?? null, [allStudents]);
  const userStudentId = user?.studentId;
  const loadedOnce = useRef<string | null>(null);

  const refreshStudents = useCallback(async () => {
    if (!isSupabaseConfigured() || !userId) {
      setStudents([]);
      setLoading(false);
      loadedOnce.current = null;
      return;
    }

    // Индикатор загрузки — только при первой загрузке для этого пользователя;
    // дальше данные обновляются тихо, страница не мигает
    const key = `${userId}|${userRole}|${userStudentId ?? ""}`;
    if (loadedOnce.current !== key) setLoading(true);
    const supabase = createClient();

    try {
      if (userRole === "admin") {
        // ученики и зачисления — параллельно
        const [{ data, error }, { data: enr, error: enrErr }, { data: pf }] = await Promise.all([
          supabase.from("students").select("*").order("last_name", { ascending: true }),
          supabase.from("enrollments").select("student_id, course_id, ends_on"),
          supabase.from("portfolio_items").select("*"),
        ]);

        if (error) throw error;
        // Менторская часть — только ученики менторства: «только SAT» живут в разделе SAT,
        // а ушедшие со всех курсов (все зачисления закрыты) не показываются нигде.
        // Ученик без единого зачисления — старый менторский, остаётся.
        const satOnly = new Set<string>();
        if (!enrErr && enr) {
          const courses = new Map<string, Set<string>>();
          (enr as { student_id: string; course_id: string; ends_on: string | null }[]).forEach((e) => {
            const c = courses.get(e.student_id) ?? new Set<string>();
            if (!e.ends_on) c.add(e.course_id);
            courses.set(e.student_id, c);
          });
          courses.forEach((c, id) => {
            if (!c.has("mentoring")) satOnly.add(id);
          });
        }
        const items = (pf as PortfolioItem[] | null) ?? [];
        setStudents(
          ((data as DbStudent[]) ?? [])
            .filter((row) => !satOnly.has(row.id))
            .map((row) => ({ ...mapDbStudentToProfile(row), portfolio: items.filter((i) => i.student_id === row.id) })),
        );
      } else if (userRole === "student" && userStudentId) {
        const [{ data, error }, portfolio] = await Promise.all([
          supabase.from("students").select("*").eq("id", userStudentId).maybeSingle(),
          loadPortfolio(userStudentId),
        ]);

        if (error) throw error;
        setStudents(data ? [{ ...mapDbStudentToProfile(data as DbStudent), portfolio }] : []);
      } else {
        setStudents([]);
      }
      loadedOnce.current = key;
    } catch (error) {
      console.error("Failed to load students", error);
      if (loadedOnce.current !== key) setStudents([]);
    } finally {
      setLoading(false);
    }
  }, [userId, userRole, userStudentId]);

  useEffect(() => {
    if (authLoading) return;
    void refreshStudents();
  }, [authLoading, refreshStudents]);

  const getStudent = useCallback(
    (id: string) => allStudents.find((s) => s.id === id),
    [allStudents],
  );

  const fetchStudentByToken = useCallback(async (token: string) => {
    if (!isSupabaseConfigured() || !token) return null;

    const supabase = createClient();
    const { data, error } = await supabase.rpc("get_student_by_parent_token", {
      p_token: token,
    });

    if (error) {
      console.error(error);
      return null;
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;

    const profile: StudentProfile = { ...mapDbStudentToProfile(row as DbStudent), portfolio: await loadPortfolioByParentToken(token) };
    setStudents((prev) => {
      const exists = prev.some((s) => s.id === profile.id);
      return exists
        ? prev.map((s) => (s.id === profile.id ? profile : s))
        : [...prev, profile];
    });
    return profile;
  }, []);

  const updateStudent = useCallback(
    async (id: string, patch: Partial<StudentProfile>) => {
      setStudents((prev) =>
        prev.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      );

      if (!isSupabaseConfigured()) return;

      const dbPatch = mapProfileToDbPatch(patch);
      if (Object.keys(dbPatch).length === 0) return;

      const supabase = createClient();
      const { error } = await supabase
        .from("students")
        .update(dbPatch)
        .eq("id", id);

      if (error) {
        console.error("Failed to update student", error);
        await refreshStudents();
        throw error;
      }
    },
    [refreshStudents],
  );

  const updateAcademicActivities = useCallback(
    async (studentId: string, academicActivities: AcademicActivity[]) => {
      await updateStudent(studentId, { academicActivities });
    },
    [updateStudent],
  );

  const updateProjects = useCallback(
    async (studentId: string, projects: Project[]) => {
      await updateStudent(studentId, { projects });
    },
    [updateStudent],
  );

  const updateSprintTasks = useCallback(
    async (studentId: string, sprintTasks: SprintTask[]) => {
      await updateStudent(studentId, { sprintTasks });
    },
    [updateStudent],
  );

  const regenerateParentToken = useCallback(
    async (studentId: string) => {
      if (!isSupabaseConfigured()) {
        throw new Error("Supabase не настроен");
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("regenerate_parent_token", {
        p_student_id: studentId,
      });

      if (error || !data) {
        console.error(error);
        throw error ?? new Error("Не удалось обновить токен");
      }

      const token = String(data);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === studentId ? { ...s, parentAccessToken: token } : s,
        ),
      );
      return token;
    },
    [],
  );

  const deleteStudent = useCallback(
    async (studentId: string) => {
      if (!isSupabaseConfigured()) {
        throw new Error("Supabase не настроен");
      }

      const previous = allStudents;
      setStudents((prev) => prev.filter((s) => s.id !== studentId));

      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("delete_student_as_admin", {
        p_student_id: studentId,
      });

      if (!rpcError) return;

      // Fallback: прямое удаление строки, если RPC ещё не применён в БД
      const { error } = await supabase
        .from("students")
        .delete()
        .eq("id", studentId);

      if (error) {
        console.error("Failed to delete student", rpcError ?? error);
        setStudents(previous);
        throw error;
      }
    },
    [allStudents],
  );

  const value = useMemo(
    () => ({
      students,
      demoStudent,
      loading,
      getStudent,
      fetchStudentByToken,
      updateStudent,
      updateAcademicActivities,
      updateProjects,
      updateSprintTasks,
      regenerateParentToken,
      deleteStudent,
      refreshStudents,
    }),
    [
      students,
      demoStudent,
      loading,
      getStudent,
      fetchStudentByToken,
      updateStudent,
      updateAcademicActivities,
      updateProjects,
      updateSprintTasks,
      regenerateParentToken,
      deleteStudent,
      refreshStudents,
    ],
  );

  return (
    <StudentsContext.Provider value={value}>{children}</StudentsContext.Provider>
  );
}

export function useStudents() {
  const ctx = useContext(StudentsContext);
  if (!ctx) {
    throw new Error("useStudents must be used within StudentsProvider");
  }
  return ctx;
}
