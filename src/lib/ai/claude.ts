import "server-only";
import { HttpError } from "@/lib/supabase/admin";

/**
 * Вызов Claude API (Anthropic) с принудительным инструментом — ответ приходит структурированным JSON.
 * Ключ — переменная ANTHROPIC_API_KEY (Vercel). Модель — ANTHROPIC_MODEL (по умолчанию claude-haiku-5-5; качественнее — claude-sonnet-5-5).
 * ANTHROPIC_API_BASE — только для локальных тестов (подставной сервер).
 */

export type ContentBlock =
  | { type: "text"; text: string; cache_control?: { type: "ephemeral" } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } | { type: "text"; media_type: "text/plain"; data: string }; cache_control?: { type: "ephemeral" } }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string }; cache_control?: { type: "ephemeral" } };

export interface ClaudeTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function callTool<T>(input: { system: string; content: ContentBlock[]; tool: ClaudeTool; maxTokens: number }): Promise<T> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, "ai_not_configured", "ИИ не подключён: нет ключа ANTHROPIC_API_KEY. Сообщите администратору.");
  const base = process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com";
  const model = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";

  let res: Response;
  try {
    res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: input.maxTokens,
        system: input.system,
        tools: [input.tool],
        tool_choice: { type: "tool", name: input.tool.name },
        messages: [{ role: "user", content: input.content }],
      }),
    });
  } catch {
    throw new HttpError(502, "ai_unreachable", "ИИ сейчас недоступен (нет связи). Попробуйте через минуту.");
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* не JSON */
  }
  if (!res.ok) {
    const msg = String((json.error as { message?: string } | undefined)?.message ?? text.slice(0, 200));
    if (res.status === 401 || res.status === 403) throw new HttpError(503, "ai_key", "Ключ ИИ недействителен или истёк. Сообщите администратору.");
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after")) || 30;
      throw new HttpError(429, "ai_rate_limit", `ИИ просит подождать ${wait} с (лимит запросов).`, { retryAfter: wait });
    }
    if (res.status === 529 || res.status >= 500) throw new HttpError(503, "ai_overloaded", "ИИ перегружен. Попробуйте ещё раз через минуту.", { retryAfter: 20 });
    if (/credit|balance|billing/i.test(msg)) throw new HttpError(402, "ai_billing", "На балансе ИИ закончились деньги. Сообщите администратору.");
    if (/too large|too long|exceed|maximum/i.test(msg)) throw new HttpError(413, "ai_too_large", "Файл слишком большой для ИИ. Разделите его на части (например, по модулям).");
    throw new HttpError(502, "ai_error", `ИИ вернул ошибку: ${msg}`);
  }

  const content = (json.content as { type: string; name?: string; input?: unknown }[]) ?? [];
  const call = content.find((c) => c.type === "tool_use" && c.name === input.tool.name);
  if (!call) throw new HttpError(502, "ai_no_answer", "ИИ не вернул результат. Попробуйте ещё раз.");
  if (json.stop_reason === "max_tokens") throw new HttpError(502, "ai_truncated", "Ответ ИИ оборвался — слишком большой кусок. Попробуйте ещё раз.");
  return call.input as T;
}
