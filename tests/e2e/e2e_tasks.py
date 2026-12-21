"""E2E: задачи команды (канбан) — создать, назначить, «Мои», перенести в In progress, права на удаление, ученик не видит. После e2e_sat1–12."""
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




def get(path: str, token: str) -> tuple[int, str]:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    req = urllib.request.Request(API + path, headers={"apikey": anon(), "authorization": "Bearer " + token}, method="GET")
    try:
        r = urllib.request.urlopen(req, context=ctx)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


T = "E2E задача " + str(__import__("time").time_ns() % 100000)
sql("delete from staff_tasks where title like 'E2E задача%'")
ER = sql("select user_id from staff_members where full_name = 'Ерлан Сапаров'")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())

    # 1. Руководитель ставит задачу учителю
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/tasks")
    expect(page.get_by_role("heading", name="Задачи")).to_be_visible()
    page.get_by_role("button", name="+ Задача").click()
    page.get_by_label("Что сделать").fill(T)
    page.get_by_label("Подробности").fill("Проверить вкладку Partial")
    page.get_by_label("Кто делает").select_option(ER)
    page.get_by_label("Важность").select_option("urgent")
    page.get_by_role("button", name="Создать задачу").click()
    expect(page.get_by_text("Задача создана")).to_be_visible()
    todo = page.get_by_role("region", name="To do")
    card = todo.get_by_role("article", name=f"Задача: {T}")
    expect(card).to_be_visible()
    expect(card.get_by_text("срочно")).to_be_visible()
    expect(card.get_by_label("Задал: Алибек Зейнуллин")).to_be_visible()
    expect(card.get_by_label("Делает: Ерлан Сапаров")).to_be_visible()
    ok(sql(f"select status||'|'||priority||'|'||(created_by is not null) from staff_tasks where title='{T}'") == "todo|urgent|true", "задача в To do: срочно, видно кто задал и кому")
    page.screenshot(path=E2E_DIR + "/shots/tasks-board.png", full_page=True)
    page.get_by_role("button", name="Выйти").click()

    # 2. Учитель видит её в «Мои», берёт в работу, удалить не может
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    expect(page.get_by_role("link", name="Задачи")).to_be_visible()
    page.get_by_role("link", name="Задачи").click()
    page.get_by_role("button", name=re.compile("^Мои")).click()
    card = page.get_by_role("article", name=f"Задача: {T}")
    expect(card).to_be_visible()
    card.get_by_role("button", name="В «In progress»").click()
    expect(page.get_by_role("region", name="In progress").get_by_role("article", name=f"Задача: {T}")).to_be_visible()
    page.wait_for_timeout(800)
    ok(sql(f"select status from staff_tasks where title='{T}'") == "doing", "учитель перенёс задачу в In progress")
    page.get_by_role("region", name="In progress").get_by_role("article", name=f"Задача: {T}").get_by_role("button", name=re.compile(T)).click()
    ok(page.get_by_role("button", name="удалить задачу").count() == 0, "удалить чужую задачу учитель не может (кнопки нет)")
    page.get_by_role("region", name="In progress").get_by_role("article", name=f"Задача: {T}").get_by_role("button", name="В «Done»").click()
    page.wait_for_timeout(800)
    ok(sql(f"select status||'|'||(done_at is not null) from staff_tasks where title='{T}'") == "done|true", "Done — дата выполнения ставится сама")
    page.get_by_role("button", name="Выйти").click()

    # 3. Ученик задачи не видит
    tt = json.loads(call("/auth/v1/token?grant_type=password", {"email": "timur@students.todayscholars.local", "password": "Stud-1234"})[1]).get("access_token")
    code, body = get("/rest/v1/staff_tasks?select=title", tt)
    ok(code == 200 and T not in body, "ученик задачи команды не видит")

    # 4. Руководитель удаляет
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/tasks")
    page.get_by_role("article", name=f"Задача: {T}").get_by_role("button", name=re.compile(T)).click()
    page.get_by_role("button", name="удалить задачу").click()
    expect(page.get_by_text("Задача удалена")).to_be_visible()
    ok(sql(f"select count(*) from staff_tasks where title='{T}'") == "0", "руководитель удалил задачу")

    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E задачи команды: {len(results)} проверок пройдено")
