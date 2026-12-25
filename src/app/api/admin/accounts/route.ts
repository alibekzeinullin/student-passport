import type { SupabaseClient } from "@supabase/supabase-js";
import { errorResponse, getCaller, HttpError, loadLastSeen } from "@/lib/supabase/admin";
import { emailToLogin, loginToEmail, type AccountRow } from "@/lib/accounts";
import { generatePassword } from "@/lib/passwords";

export const dynamic = "force-dynamic";

interface StudentRow {
  id: string;
  first_name: string;
  last_name: string;
  class_name: string;
  status?: string | null;
}

interface ProfileRow {
  id: string;
  role: string;
  full_name: string;
  student_id: string | null;
}

/**
 * Кто работает с аккаунтами: ментор (админ) — со всеми учениками;
 * куратор SAT и руководитель — только с учениками SAT (менторских не видят и не трогают).
 */
async function accountsCaller(request: Request): Promise<{ admin: SupabaseClient; satOnly: boolean }> {
  const caller = await getCaller(request);
  if (!caller.active) throw new HttpError(403, "forbidden", "Аккаунт отключён");
  if (caller.profileRole === "admin") return { admin: caller.admin, satOnly: false };
  if (caller.roles.includes("head") || caller.roles.includes("sat_curator")) return { admin: caller.admin, satOnly: true };
  throw new HttpError(403, "forbidden", "Только для ментора, куратора SAT и руководителя");
}

/** Список аккаунтов учеников с последним входом. */
export async function GET(request: Request) {
  try {
    const { admin, satOnly } = await accountsCaller(request);

    const users: { id: string; email?: string; last_sign_in_at?: string | null; created_at?: string; user_metadata?: Record<string, unknown> }[] = [];
    for (let page = 1; page < 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      users.push(...data.users);
      if (data.users.length < 1000) break;
    }

    const { data: profiles, error: pErr } = await admin.from("profiles").select("id, role, full_name, student_id");
    if (pErr) throw pErr;
    const { data: students, error: sErr } = await admin.from("students").select("*");
    if (sErr) throw sErr;
    const { data: enrolls, error: eErr } = await admin.from("enrollments").select("student_id, course_id, ends_on");
    if (eErr) throw eErr;
    const coursesByStudent = new Map<string, string[]>();
    const everByStudent = new Map<string, string[]>();
    for (const e of (enrolls as { student_id: string; course_id: string; ends_on: string | null }[]) ?? []) {
      everByStudent.set(e.student_id, [...(everByStudent.get(e.student_id) ?? []), e.course_id]);
      if (!e.ends_on) coursesByStudent.set(e.student_id, [...(coursesByStudent.get(e.student_id) ?? []), e.course_id]);
    }

    const seen = await loadLastSeen(admin);
    const userById = new Map(users.map((u) => [u.id, u]));
    const profileByStudent = new Map(
      ((profiles as ProfileRow[]) ?? [])
        .filter((p) => p.student_id && p.role === "student")
        .map((p) => [p.student_id as string, p]),
    );

    const rows: AccountRow[] = ((students as (StudentRow & { is_demo?: boolean })[]) ?? []).filter((s) => !s.is_demo).map((s) => {
      const profile = profileByStudent.get(s.id);
      const user = profile ? userById.get(profile.id) : undefined;
      const email = user?.email ?? "";
      return {
        studentId: s.id,
        userId: user?.id ?? null,
        name: `${s.last_name} ${s.first_name}`.trim(),
        className: s.class_name ?? "",
        status: s.status === "paused" ? "paused" : "active",
        login: emailToLogin(email),
        email,
        lastSignInAt: (user && seen.get(user.id)) ?? user?.last_sign_in_at ?? null,
        createdAt: user?.created_at ?? null,
        mustChangePassword: Boolean(user?.user_metadata?.must_change_password),
        courses: coursesByStudent.get(s.id) ?? [],
        sections: coursesByStudent.get(s.id) ?? everByStudent.get(s.id) ?? ["mentoring"],
        left: everByStudent.has(s.id) && !coursesByStudent.has(s.id),
      };
    });
    rows.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    return Response.json({ accounts: satOnly ? rows.filter((r) => r.courses.includes("sat")) : rows });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Создать аккаунт ученика с временным паролем. */
export async function POST(request: Request) {
  try {
    const { admin, satOnly } = await accountsCaller(request);
    if (satOnly) throw new HttpError(403, "forbidden", "Новых учеников SAT создавайте в «Группы» → «+ Новый ученик»");
    const body = (await request.json()) as {
      fullName?: string;
      login?: string;
      className?: string;
      school?: string;
      educationSystem?: string;
      /** mentoring — менторство (по умолчанию), sat — только SAT (группу назначают в «SAT · группы») */
      course?: "mentoring" | "sat";
    };
    const fullName = body.fullName?.trim() ?? "";
    const login = body.login?.trim().toLowerCase() ?? "";
    if (!fullName || !login) throw new HttpError(400, "bad_request", "Укажите имя и логин");
    if (!login.includes("@") && !/^[a-z0-9._-]{3,40}$/.test(login)) {
      throw new HttpError(400, "bad_login", "Логин: латиница, цифры, точка, дефис — от 3 символов");
    }

    const [firstName, ...rest] = fullName.split(/\s+/);
    const password = generatePassword();
    const { data, error } = await admin.auth.admin.createUser({
      email: loginToEmail(login),
      password,
      email_confirm: true,
      user_metadata: {
        role: "student",
        full_name: fullName,
        first_name: firstName,
        last_name: rest.join(" "),
        class_name: body.className?.trim() ?? "",
        school: body.school?.trim() ?? "",
        education_system: body.educationSystem || "Национальная",
        must_change_password: true,
      },
    });
    if (error) {
      if (error.message.toLowerCase().includes("already")) {
        throw new HttpError(409, "exists", "Такой логин уже занят");
      }
      throw error;
    }
    if (body.course !== "sat" && data.user) {
      // Зачисление на менторство (таблица появляется с migration-sat-1.sql; без неё — пропускаем)
      const { data: profile } = await admin.from("profiles").select("student_id").eq("id", data.user.id).maybeSingle();
      const studentId = (profile as { student_id?: string | null } | null)?.student_id;
      if (studentId) {
        const { error: eErr } = await admin.from("enrollments").insert({ student_id: studentId, course_id: "mentoring" });
        if (eErr && !eErr.message.includes("does not exist") && !eErr.message.includes("Could not find")) {
          console.error("mentoring enrollment", eErr);
        }
      }
    }
    return Response.json({ userId: data.user?.id, login: emailToLogin(loginToEmail(login)), password });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Сбросить пароль: новый временный, при входе попросит сменить. */
export async function PATCH(request: Request) {
  try {
    const { admin, satOnly } = await accountsCaller(request);
    const body = (await request.json()) as { userId?: string };
    if (!body.userId) throw new HttpError(400, "bad_request", "Нет userId");

    const { data: target, error: getErr } = await admin.auth.admin.getUserById(body.userId);
    if (getErr || !target.user) throw new HttpError(404, "not_found", "Аккаунт не найден");

    const { data: profile } = await admin.from("profiles").select("role, student_id").eq("id", body.userId).maybeSingle();
    if ((profile as { role?: string } | null)?.role !== "student") {
      throw new HttpError(403, "forbidden", "Здесь сбрасываются только пароли учеников — сотрудников см. «Команда»");
    }
    if (satOnly) {
      const studentId = (profile as { student_id?: string | null } | null)?.student_id;
      const { count } = studentId
        ? await admin.from("enrollments").select("id", { count: "exact", head: true }).eq("student_id", studentId).eq("course_id", "sat").is("ends_on", null)
        : { count: 0 };
      if (!count) throw new HttpError(403, "forbidden", "Можно сбрасывать пароли только ученикам SAT");
    }

    const password = generatePassword();
    const { error } = await admin.auth.admin.updateUserById(body.userId, {
      password,
      user_metadata: { ...(target.user.user_metadata ?? {}), must_change_password: true },
    });
    if (error) throw error;
    return Response.json({ login: emailToLogin(target.user.email ?? ""), password });
  } catch (err) {
    return errorResponse(err);
  }
}
