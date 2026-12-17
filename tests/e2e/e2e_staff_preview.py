"""E2E: «Посмотреть как сотрудник» — руководитель видит сайт глазами учителя, только чтение. После e2e_sat1–12."""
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


ER = sql("select id from auth.users where email like 'erlan.saparov%'")
AL = sql("select id from auth.users where email like 'alibek@%'")
G = sql("select id from groups where name='SAT-3B'")


def get(path: str, token: str, preview: str) -> str:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    req = urllib.request.Request(API + path, headers={"apikey": anon(), "authorization": "Bearer " + token, "x-preview-user": preview})
    try:
        return urllib.request.urlopen(req, context=ctx).read().decode()
    except urllib.error.HTTPError as e:
        return e.read().decode()


al = json.loads(call("/auth/v1/token?grant_type=password", {"email": "alibek@students.todayscholars.local", "password": "Admin-1234"})[1])["access_token"]
er = json.loads(call("/auth/v1/token?grant_type=password", {"email": "erlan.saparov@students.todayscholars.local", "password": "Erlan-New-2026"})[1])["access_token"]
mine_er = get("/rest/v1/rpc/my_sat_groups", er, "")
ok(get("/rest/v1/rpc/my_sat_groups", al, ER) == mine_er, "руководитель видит группы так же, как учитель")
ok(get("/rest/v1/rpc/my_sat_groups", er, AL) == mine_er, "учитель чужими глазами смотреть не может")
TIMUR = sql("select id from students where first_name='Тимур'")
ok("read-only" in get(f"/rest/v1/rpc/sat_feedback_save?p_student={TIMUR}&p_subject=math&p_strengths=%7Bx%7D&p_growth=%7B%7D", al, ER), "в предпросмотре сотрудника база только читает")

marks = lambda: sql("select count(*) || '/' || coalesce(max(updated_at)::text, '-') from lesson_marks")
before = marks()
# занятие учителя на этой неделе (группа SAT-3B, Math — Ерлан)
sql("delete from lessons where title = 'E2E preview Math'")
sql("insert into lessons (group_id, lesson_date, starts_at, duration_min, title) select id, current_date, '10:00', 60, 'E2E preview Math' from groups where name = 'SAT-3B'")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1100}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/team")
    page.get_by_role("button", name="Посмотреть как сотрудник: Ерлан Сапаров").click()
    banner = page.get_by_role("status", name="Предпросмотр сотрудника")
    expect(banner).to_contain_text("Ерлан Сапаров")
    page.wait_for_url(re.compile(r"/admin"))
    expect(page.get_by_text("Учитель SAT", exact=True)).to_be_visible()
    ok(page.get_by_role("link", name="Команда").count() == 0, "меню как у учителя — без разделов руководителя")
    page.goto(BASE + "/admin/lessons")
    expect(page.get_by_role("button", name="Мои")).to_be_visible()
    page.wait_for_timeout(2500)
    ok(page.get_by_text("Предпросмотр: только просмотр").count() == 0, "расписание в предпросмотре грузится без ошибки «только просмотр»")
    expect(page.get_by_role("button", name=re.compile("E2E preview Math")).first).to_be_visible()
    ok(True, "в предпросмотре сотрудника видно его занятия на неделе")
    page.screenshot(path=E2E_DIR + "/shots/staff-preview.png")
    for path in ["/admin/results", "/admin/tests", "/admin/homework", "/admin/groups"]:
        page.goto(BASE + path)
        page.wait_for_timeout(2500)
        ok(page.get_by_text("Предпросмотр: только просмотр").count() == 0, f"{path} в предпросмотре открывается без ошибки")
    page.goto(BASE + "/admin/lessons")
    btn = page.get_by_role("button", name=re.compile("E2E preview Math")).first
    if btn.count():
        btn.click()
        chip = page.get_by_role("radio", name=re.compile("Был|Пришёл|присутств", re.I)).first
        if chip.count():
            chip.click()
            page.wait_for_timeout(1500)
    ok(marks() == before, "в предпросмотре сотрудника отметки не сохраняются")
    banner.get_by_role("button", name="Выйти из предпросмотра").click()
    page.wait_for_url(BASE + "/admin/team")
    ok(page.get_by_role("status", name="Предпросмотр сотрудника").count() == 0, "вышли — снова свой кабинет")
    sql("delete from lessons where title = 'E2E preview Math'")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E предпросмотр сотрудника: {len(results)} проверок пройдено")
