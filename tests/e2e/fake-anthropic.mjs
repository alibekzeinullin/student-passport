// Поддельный Claude API для e2e загрузки тестов через ИИ (порт 3998).
// POST /mode {"mode":"ok"|"401"|"429once"|"split"} — переключить поведение; GET /log — что приходило.
// Запрос без инструментов (отчёт после встречи) — пишется в fake-anthropic.log и получает готовый текст;
// если в заметках «СЛОМАЙСЯ» — ошибка 529 (проверка запасного шаблона).
import http from "node:http";
import fs from "node:fs";

const TEXT_LOG = new URL("./fake-anthropic.log", import.meta.url).pathname;
let textN = 0;

let mode = "ok";
let seen429 = false;
const log = [];

const VERBAL = {
  1: { kind: "choice", passage: "The scientist's findings were ______ by later studies.", stem: "Which choice completes the text with the most logical and precise word?", options: ["refuted", "corroborated", "ignored", "hidden"], answer: "B", answer_from_key: true, topic: "Words in Context", has_figure: false, figure_note: "", unsure: "" },
  2: { kind: "choice", passage: "Maya Angelou wrote poems and memoirs.", stem: "Which choice best states the main idea?", options: ["A) She wrote.", "B) She sang.", "C) She painted.", "D) She danced."], answer: "A", answer_from_key: false, topic: "Central Ideas and Details", has_figure: false, figure_note: "", unsure: "" },
  3: { kind: "choice", passage: "", stem: "Which choice completes the text so that it conforms to the conventions of Standard English?", options: ["its", "it's", "its'", "it is'"], answer: "A", answer_from_key: true, topic: "Boundaries", has_figure: false, figure_note: "", unsure: "Вариант D плохо читается в скане" },
};
const MATH = {
  1: { kind: "input", passage: "", stem: "If $3x + 5 = 20$, what is the value of $x$?", options: [], answer: "5", answer_from_key: true, topic: "Linear equations in one variable", has_figure: false, figure_note: "", unsure: "" },
  2: { kind: "choice", passage: "", stem: "The graph of $y = x^{2} - 4$ is shown. What is the $y$-intercept?", options: ["$-4$", "$0$", "$2$", "$4$"], answer: "A", answer_from_key: true, topic: "Nonlinear functions", has_figure: true, figure_note: "график параболы", unsure: "" },
};

http
  .createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (code, body, headers = {}) => {
        res.writeHead(code, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (req.url === "/mode") {
        mode = JSON.parse(Buffer.concat(chunks).toString()).mode;
        seen429 = false;
        return send(200, { mode });
      }
      if (req.url === "/log") return send(200, log);
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (!body.tools) {
        fs.appendFileSync(TEXT_LOG, JSON.stringify({ url: req.url, key: req.headers["x-api-key"], body }) + "\n");
        if (JSON.stringify(body).includes("СЛОМАЙСЯ")) return send(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
        textN += 1;
        return send(200, { id: "msg_e2e", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: `Салем! ИИ-вступление №${textN}: сегодня обсудили **эссе**.` }] });
      }
      const tool = body.tools?.[0]?.name;
      const content = body.messages?.[0]?.content ?? [];
      const text = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
      log.push({ key: req.headers["x-api-key"], model: body.model, tool, blocks: content.map((c) => c.type), cached: content.some((c) => c.cache_control), text });
      if (mode === "401") return send(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
      if (mode === "429once" && !seen429 && tool === "test_questions") {
        seen429 = true;
        return send(429, { type: "error", error: { type: "rate_limit_error", message: "rate limited" } }, { "retry-after": "1" });
      }
      let input;
      if (tool === "test_outline" && mode === "split") {
        // ИИ сам разрезал один сплошной список вопросов на куски — сайт должен склеить
        input = {
          title: "Week 1 Practice E2E",
          modules: [
            { title: "Reading and Writing — Practice, questions 1–2", section: "verbal", minutes: 10, calculator: false, first_question: 1, last_question: 2, page_from: 0, page_to: 0 },
            { title: "Reading and Writing — Practice, questions 3–3", section: "verbal", minutes: 5, calculator: false, first_question: 3, last_question: 3, page_from: 0, page_to: 0 },
          ],
          answer_key: "partial",
          answer_key_pages: [],
          notes: [],
        };
      } else if (tool === "test_outline") {
        input = {
          title: "Bluebook Practice E2E",
          modules: [
            { title: "Reading and Writing — Module 1", section: "verbal", minutes: 32, calculator: false, first_question: 1, last_question: 3, page_from: 0, page_to: 0 },
            { title: "Math — Module 1", section: "math", minutes: 35, calculator: true, first_question: 1, last_question: 2, page_from: 0, page_to: 0 },
          ],
          answer_key: "partial",
          answer_key_pages: [],
          notes: [],
        };
      } else {
        const m = text.match(/Extract questions (\d+) to (\d+) of the module "([^"]+)"/);
        const from = Number(m[1]);
        const to = Number(m[2]);
        const bank = m[3].startsWith("Math") ? MATH : VERBAL;
        const questions = [];
        for (let n = from; n <= to; n++) if (bank[n]) questions.push({ number: n, ...bank[n] });
        input = { questions };
      }
      send(200, { id: "msg_e2e", type: "message", role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: tool, input }] });
    });
  })
  .listen(3998, "127.0.0.1");
