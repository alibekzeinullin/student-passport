"""E2E: SAT этап 12 — контакты учеников для команды SAT, «Что перерешать» (5 тем + страница), место в группе, ачивки.
После e2e_sat1–10."""
import json
import os
import re
import ssl
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(E2E_DIR, "..", ".."))
if "ANON" not in os.environ:
    os.environ["ANON"] = next(l.split("=", 1)[1].strip() for l in open(E2E_DIR + "/keys.env") if l.startswith("ANON="))
BASE = "http://localhost:3000"
API = "https://e2e.supabase.co"
CTX = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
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


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


def logout(page: Page):
    page.goto(BASE + "/dashboard" if "/test/" in page.url else page.url)
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def token(email: str, password: str) -> str:
    req = urllib.request.Request(
        API + "/auth/v1/token?grant_type=password",
        data=json.dumps({"email": email, "password": password}).encode(),
        headers={"apikey": os.environ["ANON"], "content-type": "application/json"},
    )
    return json.loads(urllib.request.urlopen(req, context=CTX).read())["access_token"]


def rest(method: str, path: str, tok: str, body=None) -> tuple[int, str]:
    req = urllib.request.Request(
        API + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}", "content-type": "application/json"},
        method=method,
    )
    try:
        r = urllib.request.urlopen(req, context=CTX)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()



def q1(s: str) -> str:
    return sql(s)



TIMUR = sql("select id from students where first_name='Тимур'")
sql(f"update students set phone='87011234567', parent_name='Ахметова Гульнар', parent_phone='+7 702 000 11 22', sat_note='ранний SAT' where id='{TIMUR}'")

# 1. Учитель (Ерлан) получает контакты своих учеников SAT функцией; таблицу students напрямую не читает
te = token("erlan.saparov@students.todayscholars.local", "Erlan-New-2026")
code, body = rest("POST", "/rest/v1/rpc/sat_students_basic", te, {"p_students": [TIMUR]})
ok(code == 200 and "87011234567" in body and "Ахметова Гульнар" in body, "учитель SAT видит телефон ученика и родителя")
code, body = rest("GET", f"/rest/v1/students?id=eq.{TIMUR}&select=parent_access_token", te)
ok(code == 200 and body.strip() == "[]", "закрытые поля ученика учителю по-прежнему не видны")
# Ученик не получает чужие контакты и свою «Важное» (заметка только для сотрудников)
tt = token("timur@students.todayscholars.local", "Stud-1234")
AYLIN = sql("select id from students where first_name='Айлин'")
code, body = rest("POST", "/rest/v1/rpc/sat_students_basic", tt, {"p_students": [TIMUR, AYLIN]})
ok(code == 200 and body.strip() == "[]", "ученик не видит ни чужие контакты, ни заметку о себе")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1600, "height": 900}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 2. Учитель: кнопка «Контакты учеников и родителей» и карточка ученика
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/results")
    page.get_by_role("button", name=re.compile("^SAT-3B")).first.click() if page.get_by_role("button", name=re.compile("^SAT-3B")).count() else None
    page.get_by_role("button", name="Контакты учеников и родителей").click()
    box = page.get_by_role("region", name="Контакты группы")
    expect(box.get_by_role("link", name="87011234567")).to_have_attribute("href", "tel:87011234567")
    expect(box.get_by_text("Ахметова Гульнар")).to_be_visible()
    ok(box.get_by_role("link", name="WhatsApp").count() >= 2, "контакты группы: звонок и WhatsApp ученику и родителю")
    page.screenshot(path=f"{SHOTS}/sat12-contacts.png", full_page=True)
    logout(page)

    # 3. Ученик: место в группе подписано, «Что перерешать» — до 5 тем, остальные на отдельной странице
    for i in range(1, 7):
        pid = sql(f"insert into practices (group_id, title, practice_date, max_score, section) select group_id, 'Неделя {i} · Math', current_date - {10 - i}, 10, 'math' from enrollments where student_id='{TIMUR}' and course_id='sat' and ends_on is null returning id")
        sql(f"insert into practice_results (practice_id, student_id, correct, attempt) values ('{pid}', '{TIMUR}', {i + 2}, 1)")
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    ok(page.get_by_text("Место в группе").count() == 0, "карточки «Место в группе» больше нет")
    redo = page.locator("section", has=page.get_by_role("heading", name="Что перерешать"))
    expect(redo.get_by_role("link", name=re.compile(r"Все темы \(\d+\)"))).to_be_visible()
    ok(redo.locator("li > button").count() == 5, "на главной в «Что перерешать» 5 тем")
    expect(page.get_by_role("heading", name="Achievements")).to_be_visible()
    sect = page.locator("section", has=page.get_by_label(re.compile("^Посещаемость:"))).first.bounding_box()
    ok(sect is not None and sect["width"] > 1300, "кабинет SAT во всю ширину экрана")
    page.screenshot(path=f"{SHOTS}/sat12-student.png", full_page=True)
    redo.get_by_role("link", name=re.compile("Все темы")).click()
    page.wait_for_url(BASE + "/dashboard/redo")
    expect(page.get_by_role("heading", name="Что перерешать").first).to_be_visible()
    expect(page.locator("li > button").nth(5)).to_be_visible()
    ok(page.locator("li > button").count() >= 6, "на странице «Что перерешать» все темы")
    ok(page.evaluate("document.documentElement.dataset.theme") == "sat", "страница «Что перерешать» в теме SAT")
    # отдельные страницы: все домашки, комментарии, тесты, награды — в теме SAT и с данными
    for path, head in [("homework", "Домашние задания"), ("comments", "Комментарии учителей"), ("tests", "Тесты"), ("achievements", "Achievements")]:
        page.goto(f"{BASE}/dashboard/{path}")
        expect(page.get_by_role("heading", name=head, exact=True).first).to_be_visible()
        ok(page.evaluate("document.documentElement.dataset.theme") == "sat", f"страница /dashboard/{path} в теме SAT")
    expect(page.get_by_text(re.compile(r"Получено \d+ из \d+"))).to_be_visible()
    logout(page)

    ok(not errors, "без ошибок на страницах: " + "; ".join(errors[:3]))
    browser.close()

print(f"E2E SAT этап 12: {len(results)} проверок пройдено")
