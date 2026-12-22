"""E2E: расписание — мок сразу в нескольких группах («Название», проводит куратор), мок в «Мои» у учителей группы, «Требует внимания» учителю — только своё. После e2e_sat1–12."""
import json
import os
import re
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
API = "https://e2e.supabase.co"
results: list[str] = []


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


def anon() -> str:
    for line in open(E2E_DIR + "/keys.env"):
        if line.startswith("ANON="):
            return line.split("=", 1)[1].strip()
    return ""


def call(path: str, body: dict, token: str | None = None) -> tuple[int, str]:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    h = {"apikey": anon(), "content-type": "application/json"}
    if token:
        h["authorization"] = "Bearer " + token
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers=h, method="POST")
    try:
        r = urllib.request.urlopen(req, context=ctx)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def login(page, name: str, pw: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(name)
    page.get_by_placeholder("Введите пароль").fill(pw)
    page.get_by_role("button", name="Войти").click()




T = "Mock E2E " + str(__import__("time").time_ns() % 100000)
A = sql("select id from groups where name='SAT-3A'")
B = sql("select id from groups where name='SAT-3B'")
sql("delete from lessons where title like 'Mock E2E%'")
# пароль Даны мог поменять e2e_curator_marks — ставим известный
sql("update auth.users set encrypted_password = crypt('Dana-1234', gen_salt('bf')) where email like 'dana.erlanova%'")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    page.get_by_role("button", name="+ Добавить занятие: office hours, инфосессия, мок").click()
    page.locator("#ex-kind").select_option("mock")
    ok(page.get_by_text("Название", exact=True).count() == 1 and page.get_by_text("Что", exact=True).count() == 0, "поле называется «Название»")
    grp = page.get_by_role("group", name="Группы")
    grp.get_by_role("button", name="Все группы").click()  # снять все
    grp.get_by_label("SAT-3A").check()
    grp.get_by_label("SAT-3B").check()
    expect(page.get_by_text(re.compile("Проводит куратор группы: SAT-3A — Дана Ерланова"))).to_be_visible()
    page.locator("#ex-time").fill("11:00")
    page.locator("#ex-dur").fill("120")
    page.locator("#ex-title").fill(T)
    page.get_by_role("button", name="Добавить: мок (экзамен)").click()
    expect(page.get_by_text(re.compile("групп: 2"))).to_be_visible()
    got = sql(f"select string_agg(g.name, ',' order by g.name) from lessons l join groups g on g.id = l.group_id where l.title = '{T}' and l.kind = 'mock'")
    ok(got == "SAT-3A,SAT-3B", f"мок создан сразу в двух выбранных группах ({got})")

    # «Все группы»: у мока свой цвет и «Проводит», не учитель предмета
    page.get_by_role("button", name="Все группы", exact=True).last.click()
    card = page.get_by_role("button", name=re.compile(T)).first
    expect(card).to_be_visible()
    title = card.get_attribute("title") or ""
    ok(title.startswith("Проводит: Дана Ерланова") or title.startswith("Проводит:"), f"у мока подпись «Проводит», а не «Ведёт» ({title})")
    style = card.get_attribute("style") or ""
    ok("220, 38, 38" in style or "dc2626" in style.lower(), "мок — красным цветом мока, рамка целиком в цвет")

    # Учитель Math группы SAT-3B видит мок своей группы в «Мои»
    page.get_by_role("button", name="Выйти").click()
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    expect(page.get_by_role("button", name="Мои", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name=re.compile(T)).first).to_be_visible()
    ok(page.get_by_role("button", name=re.compile(T)).count() == 1, "мок своей группы — в «Мои» у учителя (чужой группы — нет)")

    # Учитель Verbal (Дана) в SAT-3B не видит в «Требует внимания» пропуск темы Math
    page.get_by_role("button", name="Выйти").click()
    login(page, "dana.erlanova", "Dana-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    page.wait_for_timeout(3000)
    att = page.get_by_label("Требует внимания")
    ok(att.get_by_text("пропустил(а): Circles").count() == 0, "учителю Verbal не показывают пропуски по Math")

    sql("delete from lessons where title like 'Mock E2E%'")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E события расписания: {len(results)} проверок пройдено")
