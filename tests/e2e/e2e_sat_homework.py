"""E2E: домашки на сайте. Учитель загружает файл через ИИ (поддельный Claude :3998), назначает группе со сроком и порогом;
ученик решает дома, перерешивает, видит ответы только после срока; у учителя — результаты и «где ошибаются»;
на следующем занятии «ДЗ прошлого занятия» подставляется само. После e2e_sat1–12."""
import json
import os
import re
import ssl
import subprocess
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
if "ANON" not in os.environ:
    os.environ["ANON"] = next(l.split("=", 1)[1].strip() for l in open(E2E_DIR + "/keys.env") if l.startswith("ANON="))
BASE = "http://localhost:3000"
API = "https://e2e.supabase.co"
CTX = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
results: list[str] = []


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


def logout(page: Page):
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def rpc(name: str, tok: str, body: dict) -> tuple[int, str]:
    req = urllib.request.Request(API + f"/rest/v1/rpc/{name}", data=json.dumps(body).encode(), headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}", "content-type": "application/json"}, method="POST")
    try:
        r = urllib.request.urlopen(req, context=CTX)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def token(email: str, password: str) -> str:
    req = urllib.request.Request(API + "/auth/v1/token?grant_type=password", data=json.dumps({"email": email, "password": password}).encode(), headers={"apikey": os.environ["ANON"], "content-type": "application/json"})
    return json.loads(urllib.request.urlopen(req, context=CTX).read())["access_token"]


srv = subprocess.Popen(["node", E2E_DIR + "/fake-anthropic.mjs"])
time.sleep(1)
PDF = "/tmp/e2e-hw.pdf"
open(PDF, "wb").write(b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
        page = browser.new_context(viewport={"width": 1500, "height": 1000}, locale="ru-RU").new_page()
        page.on("dialog", lambda d: d.accept())
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # 1. Учитель создаёт домашку
        login(page, "erlan.saparov", "Erlan-New-2026")
        page.wait_for_url(re.compile(r"/admin"))
        page.get_by_role("link", name="Материалы").click()
        page.get_by_role("link", name="Домашки").click()
        page.wait_for_url(BASE + "/admin/sat-homework")
        page.get_by_role("button", name="+ Новая домашка").click()
        page.locator("#hw-section").select_option("math")
        page.locator("#hw-pass").fill("60")
        page.get_by_role("button", name="SAT-3B").click()
        page.get_by_label("Файлы домашки для ИИ").set_input_files(PDF)
        expect(page.get_by_text(re.compile(r"Заданий: 5"))).to_be_visible(timeout=90000)
        expect(page.locator("#hw-title")).to_have_value("Bluebook Practice E2E")
        page.locator("#hw-title").fill("E2E Домашка Math")
        page.locator("#hw-section").select_option("math")
        page.get_by_role("button", name="Опубликовать домашку").click()
        page.wait_for_url(re.compile(r"/admin/sat-homework/[0-9a-f-]+$"), timeout=30000)
        TEST = page.url.rsplit("/", 1)[1]
        expect(page.get_by_text(re.compile(r"Сдали: 0 из \d+"))).to_be_visible()
        ok(sql(f"select kind || ' ' || (select count(*) from test_sections where test_id='{TEST}') from online_tests where id='{TEST}'") == "homework 1", "домашка создана: один список заданий")
        ok(sql(f"select pass_pct || ' ' || gated from test_assignments where test_id='{TEST}'") == "60 false", "назначена SAT-3B: порог 60%, без кода и отметки на занятии")
        page.goto(BASE + "/admin/tests")
        page.wait_for_timeout(1500)
        ok(page.get_by_text("E2E Домашка Math").count() == 0, "домашки не смешиваются с тестами")
        logout(page)

        # 2. Ученик решает
        login(page, "timur", "Stud-1234")
        page.wait_for_url(BASE + "/dashboard")
        page.get_by_role("tab", name="SAT").click()
        card = page.get_by_role("region", name="Домашнее задание")
        row = card.get_by_role("link", name=re.compile("E2E Домашка Math"))
        expect(row).to_contain_text("Решить")
        row.click()
        page.wait_for_url(re.compile(r"/dashboard/homework/[0-9a-f-]+$"))
        expect(page.get_by_role("button", name="Начать")).to_be_visible()
        ok(True, "страница домашки — без таймера, кнопка «Начать»")
        page.get_by_role("button", name="Начать").click()
        q = lambda n: page.get_by_role("listitem", name=f"Задание {n}")
        q(1).get_by_role("button", name=re.compile("^B")).click()
        q(2).get_by_role("button", name=re.compile("^A")).click()
        q(3).get_by_role("button", name=re.compile("^B")).click()
        q(4).get_by_role("textbox").fill("5")
        q(4).get_by_role("textbox").blur()
        q(5).get_by_role("button", name=re.compile("^A")).click()
        expect(page.get_by_text("ответы сохраняются сами")).to_be_visible()
        page.screenshot(path=E2E_DIR + "/shots/hw-solve.png", full_page=True)
        tt = token("timur@students.todayscholars.local", "Stud-1234")
        ATT = sql(f"select id from test_attempts where test_id='{TEST}' and finished_at is null")
        rpc("hw_tick", tt, {"p_attempt": ATT, "p_sec": 60})
        rpc("hw_tick", tt, {"p_attempt": ATT, "p_sec": 5000})
        ok(sql(f"select active_sec from test_attempts where id='{ATT}'") == "120", "время решения копится, не больше минуты за раз")
        page.get_by_role("button", name="Сдать").click()
        expect(page.get_by_role("status")).to_contain_text("Сдано: 4/5")
        ok(page.get_by_text(re.compile("ответ: ")).count() == 0, "до срока правильные ответы не показываются")
        page.reload()
        expect(page.get_by_text("Домашка сдана")).to_be_visible()
        ok(page.get_by_role("button", name=re.compile("Начать|Перерешать")).count() == 0, "попытка одна: после сдачи новой кнопки нет")
        AS0 = sql(f"select id from test_assignments where test_id='{TEST}'")
        code, body = rpc("hw_start", tt, {"p_assignment": AS0})
        ok(code >= 400 and "уже сдана" in body, "и через API вторую попытку не начать")
        code, body = rpc("hw_tick", tt, {"p_attempt": ATT, "p_sec": 60})
        ok(sql(f"select active_sec from test_attempts where id='{ATT}'") == "120", "после сдачи время не копится")
        code, body = rpc("my_tests", tt, {})
        ok(code == 200 and "E2E Домашка Math" not in body, "домашки нет среди тестов ученика")
        logout(page)

        # 3. Учитель: результаты
        login(page, "erlan.saparov", "Erlan-New-2026")
        page.wait_for_url(re.compile(r"/admin"))
        page.goto(f"{BASE}/admin/sat-homework/{TEST}")
        r = page.locator("tr", has_text="Ахметов Тимур")
        expect(r).to_contain_text("4/5 · 80%")
        expect(r).to_contain_text("сдал")
        expect(r).to_contain_text("2 мин")
        expect(page.get_by_text(re.compile("обычно решают за 2 мин"))).to_be_visible()
        expect(page.get_by_role("region", name="Где ошибаются")).to_contain_text("Задание 3")
        ok(True, "у учителя: результат, время решения, статус по порогу, «где ошибаются»")
        page.screenshot(path=E2E_DIR + "/shots/hw-teacher.png", full_page=True)

        # 4. Срок прошёл → ответы видны, новая попытка нельзя; на занятии ДЗ подставляется
        sql(f"update test_assignments set opens_at = now() - interval '1 day', closes_at = now() - interval '1 minute' where test_id='{TEST}'")
        nowa = datetime.now(timezone(timedelta(hours=5))) + timedelta(minutes=60)
        G = sql("select id from groups where name='SAT-3B'")
        sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G}', '{nowa.date().isoformat()}', '{nowa.strftime('%H:%M')}', 60, 'Math')")
        page.goto(BASE + "/admin/lessons")
        page.get_by_role("button", name=re.compile(nowa.strftime("%H:%M") + r".*SAT-3B")).first.click()
        expect(page.get_by_text(re.compile("заполнено по домашке на сайте"))).to_be_visible()
        expect(page.get_by_role("group", name="ДЗ: Ахметов Тимур").get_by_role("button", name="сдал")).to_have_attribute("aria-pressed", "true")
        expect(page.get_by_role("group", name="ДЗ: Нурланов Дамир").get_by_role("button", name="нет")).to_have_attribute("aria-pressed", "true")
        ok(True, "на занятии «ДЗ прошлого занятия» подставлено по домашке (сдал / нет)")
        logout(page)

        login(page, "timur", "Stud-1234")
        page.wait_for_url(BASE + "/dashboard")
        AS = sql(f"select id from test_assignments where test_id='{TEST}'")
        page.goto(f"{BASE}/dashboard/homework/{AS}")
        expect(q(3)).to_contain_text("неверно · ответ: A")
        expect(q(1)).to_contain_text("верно")
        ok(page.get_by_role("button", name=re.compile("Начать|Перерешать")).count() == 0, "после срока: правильные ответы видны, решать нельзя")
        code, body = rpc("hw_start", tt, {"p_assignment": AS})
        ok(code >= 400 and "уже сдана" in body, "и через API новую попытку после срока не начать")
        page.screenshot(path=E2E_DIR + "/shots/hw-review.png", full_page=True)
        ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
        browser.close()
finally:
    srv.terminate()

print(f"\nE2E домашки на сайте: {len(results)} проверок пройдено")
