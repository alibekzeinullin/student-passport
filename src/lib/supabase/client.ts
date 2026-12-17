import { createBrowserClient } from "@supabase/ssr";
import { getPreview, PREVIEW_READONLY } from "@/lib/preview";

function readSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
  return { url, key };
}

function looksLikePlaceholder(value: string) {
  const lower = value.toLowerCase();
  return (
    !value ||
    value.includes("…") ||
    value.includes("...") ||
    lower.includes("your_project") ||
    lower.includes("your_anon") ||
    lower.includes("anon key") ||
    lower.includes("из supabase") ||
    lower.includes("example")
  );
}

export function isSupabaseConfigured() {
  const { url, key } = readSupabaseEnv();
  if (looksLikePlaceholder(url) || looksLikePlaceholder(key)) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname.endsWith("supabase.co") ||
        parsed.hostname.endsWith("supabase.in"))
    );
  } catch {
    return false;
  }
}

export function createClient() {
  const { url, key } = readSupabaseEnv();

  if (!isSupabaseConfigured()) {
    throw new Error(
      "Supabase не настроен. Добавьте реальные NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_ANON_KEY в .env.local (локально) или в Vercel → Settings → Environment Variables (продакшен), затем сделайте Redeploy.",
    );
  }

  const client = createBrowserClient(url, key, { global: { fetch: previewFetch } });
  // в предпросмотре функции базы вызываются через GET — база выполняет их только на чтение
  const marked = client as typeof client & { __previewRpc?: boolean };
  if (!marked.__previewRpc) {
    marked.__previewRpc = true;
    const rpc = client.rpc.bind(client);
    (client as { rpc: unknown }).rpc = ((fn: string, args?: Record<string, unknown>, options?: Record<string, unknown>) =>
      getPreview() && PREVIEW_SKIP_RPC.has(fn)
        ? // служебные записи при открытии страницы (создать занятия недели, отметить визит) в предпросмотре пропускаем
          Promise.resolve({ data: null, error: null, count: null, status: 200, statusText: "OK" })
        : getPreview()
        ? rpc(fn, args, { ...(options ?? {}), get: true }).then((r) => {
            // запись в предпросмотре база отклоняет — говорим об этом понятно
            if (r.error && /read-only transaction/i.test(r.error.message)) r.error.message = PREVIEW_READONLY;
            return r;
          })
        : rpc(fn, args, options)) as unknown as typeof client.rpc;
  }
  return client;
}

/** Функции, которые страницы вызывают при открытии ради служебной записи — в предпросмотре не нужны */
const PREVIEW_SKIP_RPC = new Set(["ensure_lessons", "log_parent_visit"]);

/** Предпросмотр кабинета ученика: заголовок с учеником и запрет любых записей ещё до отправки */
const previewFetch: typeof fetch = (input, init) => {
  const preview = getPreview();
  if (!preview) return fetch(input, init);
  // запросы самого вошедшего (его профиль и роли) идут без предпросмотра
  const own = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (own.has("x-no-preview")) {
    own.delete("x-no-preview");
    return fetch(input, { ...init, headers: own });
  }
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const isData = url.includes("/rest/v1/") || url.includes("/storage/v1/") || url.includes("/functions/v1/");
  if (isData && method !== "GET" && method !== "HEAD") {
    return Promise.resolve(
      new Response(JSON.stringify({ message: PREVIEW_READONLY, code: "PREVIEW" }), { status: 403, headers: { "content-type": "application/json" } }),
    );
  }
  if (!url.includes("/rest/v1/")) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (preview.kind === "staff" && preview.userId) headers.set("x-preview-user", preview.userId);
  else headers.set("x-preview-student", preview.studentId);
  return fetch(input, { ...init, headers });
};
