"""E2E: «Посмотреть как ученик» — сотрудник видит кабинет ученика его глазами, только чтение. После e2e_sat1–12."""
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


G = sql("select id from groups where name='SAT-3B'")
TIMUR = sql("select id from students where first_name='Тимур'")
# другой ученик той же группы, который ещё в ней учится
DARIA = sql(f"select e.student_id from enrollments e where e.group_id='{G}' and e.ends_on is null and e.student_id <> '{TIMUR}' limit 1")


def counts() -> str:
    return sql(f"select (select count(*) from test_attempts where student_id='{TIMUR}') || '/' || (select count(*) from lesson_acks where student_id='{TIMUR}') || '/' || (select count(*) from practice_results where student_id='{TIMUR}')")


before = counts()

# сервер: заголовок предпросмотра работает только у сотрудника и только на чтение
st = json.loads(call("/auth/v1/token?grant_type=password", {"email": "timur@students.todayscholars.local", "password": "Stud-1234"})[1])["access_token"]
er = json.loads(call("/auth/v1/token?grant_type=password", {"email": "erlan.saparov@students.todayscholars.local", "password": "Erlan-New-2026"})[1])["access_token"]


def get(path: str, token: str, preview: str) -> str:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    req = urllib.request.Request(API + path, headers={"apikey": anon(), "authorization": "Bearer " + token, "x-preview-student": preview})
    try:
        return urllib.request.urlopen(req, context=ctx).read().decode()
    except urllib.error.HTTPError as e:
        return e.read().decode()


al = json.loads(call("/auth/v1/token?grant_type=password", {"email": "alibek@students.todayscholars.local", "password": "Admin-1234"})[1])["access_token"]
ok(DARIA in get("/rest/v1/rpc/current_user_student_id", al, DARIA), "руководитель в предпросмотре видит ученика")
ok(DARIA not in get("/rest/v1/rpc/current_user_student_id", er, DARIA), "учителю предпросмотр не доступен — только руководителю")
ok(TIMUR in get("/rest/v1/rpc/current_user_student_id", st, DARIA), "ученик чужой кабинет через предпросмотр не откроет")
_r = get(f"/rest/v1/rpc/sat_feedback_save?p_student={TIMUR}&p_subject=math&p_strengths=%7Bx%7D&p_growth=%7B%7D", al, TIMUR)
ok(("read-only" in _r or "42501" in _r or "доступ" in _r or "прав" in _r) and sql(f"select count(*) from sat_feedback where student_id='{TIMUR}' and 'x' = any(strengths)") == "0", f"в предпросмотре база ничего не записывает ({_r[:150]})")

# занятие ЧУЖОЙ группы (SAT-D1, где Тимур не учился) сегодня: в предпросмотре его быть не должно
sql("delete from lessons where title = 'E2E чужая группа'")
sql("insert into lessons (group_id, lesson_date, starts_at, duration_min, title) select id, current_date, '09:00', 60, 'E2E чужая группа' from groups where name = 'SAT-D1'")
ok("E2E чужая группа" not in get("/rest/v1/lessons?select=title&lesson_date=gte.2000-01-01", al, TIMUR), "в предпросмотре база отдаёт только занятия ученика, не всех групп")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1100}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/results")
    page.locator(f'#res-group [data-group="{G}"]').click()
    page.get_by_role("button", name="Ахметов Тимур").first.click()
    expect(page.get_by_role("region", name="Сильные стороны и точки роста")).to_be_visible()
    ok(page.get_by_role("button", name="Посмотреть как ученик").count() == 0, "у учителя кнопки предпросмотра нет")
    page.goto(BASE + "/")
    page.evaluate("() => { localStorage.clear(); sessionStorage.clear(); }")
    page.context.clear_cookies()
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/results")
    page.locator(f'#res-group [data-group="{G}"]').click()
    page.get_by_role("button", name="Ахметов Тимур").first.click()
    page.get_by_role("button", name="Посмотреть как ученик").click()
    page.wait_for_url(BASE + "/dashboard")
    banner = page.get_by_role("status", name="Предпросмотр кабинета ученика")
    expect(banner).to_contain_text("Ахметов Тимур")
    page.get_by_role("tab", name="SAT").click()
    expect(page.get_by_text("Мои результаты", exact=True)).to_be_visible()
    expect(page.get_by_role("region", name="Домашнее задание")).to_be_visible()
    ok(True, "кабинет ученика открылся у учителя с полосой «Предпросмотр»")
    page.screenshot(path=E2E_DIR + "/shots/preview.png", full_page=True)
    # попытки что-то сделать за ученика ничего не меняют
    for name in ["Перерешать", "Прочитал(а)"]:
        b = page.get_by_role("button", name=name)
        if b.count():
            b.first.click()
            page.wait_for_timeout(1500)
    page.goto(BASE + "/dashboard/schedule")
    expect(banner).to_be_visible()
    page.wait_for_timeout(2000)
    ok(page.get_by_text("E2E чужая группа").count() == 0, "в расписании предпросмотра нет занятий чужих групп")
    ok(counts() == before, f"за ученика ничего не записалось ({before} → {counts()})")
    page.goto(BASE + "/admin/results")
    page.wait_for_url(re.compile(r"/dashboard"))
    ok(True, "в предпросмотре страницы сотрудника не открываются — сначала выйти")
    banner.get_by_role("button", name="Выйти из предпросмотра").click()
    page.wait_for_url(BASE + "/admin/results")
    expect(page.locator("#res-group")).to_be_visible()
    ok(page.get_by_role("status", name="Предпросмотр кабинета ученика").count() == 0, "вышли из предпросмотра — снова кабинет учителя")
    sql("delete from lessons where title = 'E2E чужая группа'")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E предпросмотр ученика: {len(results)} проверок пройдено")
