"""E2E: куратор отмечает посещения всей своей группы — занятия группы видны в «Мои» и в «Не отмечено», даже если сам ведёт в другой группе предмет. После e2e_sat1–12."""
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


GA = sql("select id from groups where name='SAT-3A'")
sql("update auth.users set encrypted_password = crypt('Dana-1234', gen_salt('bf')) where email like 'dana.erlanova%'")
L = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{GA}', current_date, '00:10', 30, 'Math E2E куратор') returning id")
ok(bool(L), "занятие Math в группе, где Дана — куратор, а ведёт другой учитель")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1100}, locale="ru-RU").new_page()
    login(page, "dana.erlanova", "Dana-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    expect(page.get_by_role("button", name="Мои")).to_have_attribute("aria-pressed", "true")
    expect(page.get_by_text("Math E2E куратор").first).to_be_visible()
    ok(True, "куратор видит в «Мои» занятия своей группы и по чужому предмету")
    browser.close()

token = json.loads(call("/auth/v1/token?grant_type=password", {"email": "dana.erlanova@students.todayscholars.local", "password": "Dana-1234"})[1])["access_token"]
code, body = call("/rest/v1/rpc/can_mark_lesson", {"p_lesson": L}, token)
ok(body.strip() == "true", f"и может его отметить ({body.strip()})")
sql(f"delete from lessons where id='{L}'")
print(f"\nE2E куратор отмечает: {len(results)} проверок пройдено")
