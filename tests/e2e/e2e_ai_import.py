"""E2E: загрузка теста через ИИ (поддельный Claude API на :3998 — fake-anthropic.mjs).
После e2e_sat1–12 (Ерлан — учитель SAT). next запущен с ANTHROPIC_API_KEY=test-key ANTHROPIC_API_BASE=http://127.0.0.1:3998."""
import json
import os
import re
import subprocess
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
FAKE = "http://127.0.0.1:3998"
SHOTS = E2E_DIR + "/shots"
results: list[str] = []


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


def fake(path: str, body=None):
    req = urllib.request.Request(FAKE + path, data=json.dumps(body).encode() if body is not None else None, headers={"content-type": "application/json"}, method="POST" if body is not None else "GET")
    return json.loads(urllib.request.urlopen(req).read())


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


srv = subprocess.Popen(["node", E2E_DIR + "/fake-anthropic.mjs"])
time.sleep(1)
PDF = "/tmp/e2e-mock.pdf"
open(PDF, "wb").write(b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
PNG = "/tmp/e2e-q.png"
open(PNG, "wb").write(bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000" "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"))

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
        page = browser.new_context(viewport={"width": 1500, "height": 1000}, locale="ru-RU").new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        login(page, "erlan.saparov", "Erlan-New-2026")
        page.wait_for_url(re.compile(r"/admin"))
        page.goto(BASE + "/admin/tests")
        expect(page.get_by_text("✨ Загрузить любой файл через ИИ")).to_be_visible()

        # 1. Ключ не подходит — понятное сообщение, без зависания
        fake("/mode", {"mode": "401"})
        page.get_by_label("Файлы теста для ИИ").set_input_files(PDF)
        expect(page.get_by_text("Ключ ИИ недействителен или истёк", exact=False)).to_be_visible(timeout=30000)
        ok(True, "ключ не подходит — учитель видит понятную ошибку")

        # 2. Нормальный разбор: PDF + скриншот, один раз лимит запросов (ждём и повторяем)
        fake("/mode", {"mode": "429once"})
        page.locator("#new-kind").select_option("full_mock")
        page.get_by_label("Файлы теста для ИИ").set_input_files([PDF, PNG])
        expect(page.get_by_role("status")).to_contain_text("ИИ", timeout=10000)
        expect(page.get_by_text("Модулей:", exact=False)).to_be_visible(timeout=90000)
        expect(page.locator("#imp-title")).to_have_value("Bluebook Practice E2E")
        summary = page.get_by_text(re.compile(r"Модулей: 2 · вопросов: 5"))
        expect(summary).to_be_visible()
        ok(True, "черновик: 2 модуля, 5 вопросов, название из файла")
        expect(page.get_by_text(re.compile(r"Ответ определил ИИ, а не ключ \(1\).*Reading and Writing — Module 1: вопросы 2"))).to_be_visible()
        expect(page.get_by_text(re.compile(r"Math — Module 1, вопрос 2: нужна картинка \(график параболы\)"))).to_be_visible()
        expect(page.get_by_text(re.compile(r"вопрос 3: Вариант D плохо читается"))).to_be_visible()
        ok(True, "отмечены: ответ от ИИ, нужна картинка, сомнение ИИ")
        page.screenshot(path=f"{SHOTS}/ai-import-preview.png", full_page=True)

        log = fake("/log")
        calls = [c for c in log if c["tool"]]
        ok(all(c["key"] == "test-key" for c in calls), "ключ уходит только с сервера (в заголовке запроса к ИИ)")
        ok(any(c["tool"] == "test_outline" and "document" in c["blocks"] and "image" in c["blocks"] for c in calls), "ИИ получает и PDF, и картинку")
        q = [c for c in calls if c["tool"] == "test_questions"]
        ok(len(q) >= 3 and all(c["cached"] for c in q), f"вопросы по кускам, файлы кешируются ({len(q)} запроса, один повтор после лимита)")
        ok(any("Words in context" in c["text"] for c in q), "ИИ получает список тем SAT")

        page.get_by_role("button", name="Создать тест и открыть редактор").click()
        page.wait_for_url(re.compile(r"/admin/tests/[0-9a-f-]+$"), timeout=30000)
        TEST = page.url.rsplit("/", 1)[1]
        ok(sql(f"select count(*) from test_sections where test_id='{TEST}'") == "2", "тест создан: 2 модуля")
        got = sql(f"select string_agg(s.section || q.position || ':' || q.kind || ':' || q.answer || ':' || coalesce(t.name, q.topic_label, ''), ' | ' order by s.position, q.position) from test_questions q join test_sections s on s.id=q.section_id left join sat_topics t on t.id=q.topic_id where s.test_id='{TEST}'")
        print(got)
        ok(got.startswith("verbal1:choice:B:") and "verbal2:choice:A:" in got and "math1:input:5:" in got and "math2:choice:A:" in got, "ответы и тип вопросов на месте")
        opts = sql(f"select q.options::text from test_questions q join test_sections s on s.id=q.section_id where s.test_id='{TEST}' and s.position=1 and q.position=2")
        ok('"She wrote."' in opts and "A)" not in opts, f"буквы «A)» убраны из вариантов ({opts})")
        ok(sql(f"select kind from online_tests where id='{TEST}'") == "full_mock", "тип теста — Full mock")
        # 3. ИИ разрезал один список вопросов на куски «1–2» и «3–3» — склеиваем в один модуль
        fake("/mode", {"mode": "split"})
        page.goto(BASE + "/admin/tests")
        page.locator("#new-kind").select_option("practice")
        page.get_by_label("Файлы теста для ИИ").set_input_files(PDF)
        expect(page.get_by_text(re.compile(r"Модулей: 1 · вопросов: 3"))).to_be_visible(timeout=90000)
        page.get_by_role("button", name="Создать тест и открыть редактор").click()
        page.wait_for_url(re.compile(r"/admin/tests/[0-9a-f-]+$"), timeout=30000)
        T2 = page.url.rsplit("/", 1)[1]
        got = sql(f"select count(*) || '|' || string_agg(title || '|' || minutes, ';') from test_sections where test_id='{T2}'")
        ok(got == "1|Reading and Writing — Practice|15", f"разрезанный ИИ список склеен в один модуль, время сложено ({got})")
        ok(any(c["tool"] == "test_outline" and "Never split one continuous list" in c["text"] for c in fake("/log")), "ИИ просят не резать сплошной список")
        fake("/mode", {"mode": "ok"})
        ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
        browser.close()
finally:
    srv.terminate()

print(f"\nE2E загрузка через ИИ: {len(results)} проверок пройдено")
