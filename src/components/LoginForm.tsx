"use client";

import { homeForRole } from "@/lib/staff";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Field";

export function LoginForm() {
  const { loginWithCredentials } = useAuth();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });

  const doLogin = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await loginWithCredentials(
        loginForm.email,
        loginForm.password,
      );
      if (!result.ok) {
        setError(result.error ?? "Ошибка входа");
        return;
      }
      router.push(homeForRole(result.user?.role));
    } finally {
      setBusy(false);
    }
  };

  // Самостоятельной регистрации нет: аккаунты создаёт ментор (иначе ученики, забыв логин, заводят дубли).
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      <div className="text-center">
        <h2 className="text-3xl font-light tracking-tight text-navy sm:text-4xl">
          TODAY Scholars
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Личный кабинет ученика программы: дедлайны, проекты, эссе и прогресс.
        </p>
      </div>

      <Card>
        <CardBody className="space-y-4">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void doLogin();
            }}
          >
            <div>
              <Label>Логин или email</Label>
              <Input
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                value={loginForm.email}
                onChange={(e) =>
                  setLoginForm((p) => ({ ...p, email: e.target.value }))
                }
                placeholder="aylin.duysenova или you@email.com"
              />
            </div>
            <div>
              <Label>Пароль</Label>
              <Input
                type="password"
                autoComplete="current-password"
                value={loginForm.password}
                onChange={(e) =>
                  setLoginForm((p) => ({ ...p, password: e.target.value }))
                }
                placeholder="Введите пароль"
              />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Вход…" : "Войти"}
            </Button>
            <p className="text-xs text-muted">
              Логин и пароль выдаёт ментор. Нет аккаунта или забыли пароль — напишите ментору,
              новый аккаунт заводить не нужно.
            </p>
          </form>

          {error ? <p className="text-sm text-burgundy">{error}</p> : null}
        </CardBody>
      </Card>
    </div>
  );
}
