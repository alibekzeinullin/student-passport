"""E2E: куратор и руководитель сами сбрасывают пароли ученикам SAT (страница «Входы учеников»).
Менторских учеников не видят и не трогают; учитель доступа не имеет. После e2e_sat1–12."""
import json
import os
import re
import ssl
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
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


def token(email: str, password: str) -> str:
    req = urllib.request.Request(API + "/auth/v1/token?grant_type=password", data=json.dumps({"email": email, "password": password}).encode(), headers={"apikey": os.environ["ANON"], "content-type": "application/json"})
    return json.loads(urllib.request.urlopen(req, context=CTX).read())["access_token"]


def call(method: str, tok: str, body=None) -> tuple[int, dict]:
    req = urllib.request.Request(BASE + "/api/admin/accounts", data=json.dumps(body).encode() if body is not None else None, headers={"authorization": f"Bearer {tok}", "content-type": "application/json"}, method=method)
    try:
        r = urllib.request.urlopen(req)
        return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


AYLIN = sql("select id from auth.users where email like 'aylin@%'")
DARIYA = sql("select id from auth.users where email like 'dariya.satova@%'")

# API
dana = token("dana.erlanova@students.todayscholars.local", "Dana-New-2026")
code, data = call("GET", dana)
names = [a["name"] for a in data.get("accounts", [])]
ok(code == 200 and any("Ахметов" in n for n in names) and any("Сатова" in n for n in names), f"куратор видит учеников SAT ({len(names)})")
ok(not any("Дуйсенова" in n for n in names), "менторских учеников куратор не видит")
code, data = call("PATCH", dana, {"userId": AYLIN})
ok(code == 403, "пароль менторского ученика куратор не сбросит")
code, data = call("POST", dana, {"fullName": "Новый Ученик", "login": "novyi.uchenik", "course": "sat"})
ok(code == 403 and sql("select count(*) from auth.users where email like 'novyi.uchenik%'") == "0", "создавать аккаунты здесь куратор не может (только через «Группы»)")
erlan = token("erlan.saparov@students.todayscholars.local", "Erlan-New-2026")
code, _ = call("GET", erlan)
ok(code == 403, "учитель к аккаунтам доступа не имеет")
admin = token("alibek@students.todayscholars.local", "Admin-1234")
code, data = call("GET", admin)
ok(code == 200 and any("Дуйсенова" in a["name"] for a in data["accounts"]), "ментор по-прежнему видит всех")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1400, "height": 1000}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    ok(page.get_by_role("link", name="Входы учеников").count() == 0, "у учителя нет ссылки «Входы учеников»")
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")

    login(page, "dana.erlanova", "Dana-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.get_by_role("link", name="Входы учеников").click()
    page.wait_for_url(BASE + "/admin/accounts")
    expect(page.get_by_role("heading", name="Входы учеников SAT")).to_be_visible()
    expect(page.get_by_text("Сатова Дария")).to_be_visible()
    ok(page.get_by_text("Дуйсенова Айлин").count() == 0, "на странице — только ученики SAT")
    ok(page.get_by_role("button", name="+ Создать аккаунт").count() == 0, "кнопки создания нет — подсказка про «Группы»")
    before = sql(f"select encrypted_password from auth.users where id='{DARIYA}'")
    page.locator("tr", has_text="Сатова Дария").get_by_role("button", name=re.compile("Сбросить")).click()
    expect(page.get_by_text(re.compile("показывается один раз", re.I))).to_be_visible()
    after = sql(f"select encrypted_password from auth.users where id='{DARIYA}'")
    ok(before != after, "куратор сбросил пароль ученику SAT — сайт показал новый")
    page.screenshot(path=f"{SHOTS}/sat-accounts-curator.png", full_page=True)
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E входы учеников SAT для куратора: {len(results)} проверок пройдено")
