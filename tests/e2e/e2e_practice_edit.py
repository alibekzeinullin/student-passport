"""E2E: учитель группы правит название, тему и дату практиса в «Результатах»; синхронизация с тестом правку не затирает. После e2e_sat1–12."""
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


import time
NEW = f"Неделя 1 · Math (исправлено {int(time.time()) % 10000})"
G = sql("select id from groups where name='SAT-3B'")
# чистый старт: снимаем ручные правки и пересобираем названия из тестов
sql("update practices set title_locked = false")
sql("select count(public.sync_practice(x.id)) from test_attempts x join online_tests t on t.id = x.test_id and t.kind = 'practice' where x.finished_at is not null")
P = sql(f"select id from practices where group_id='{G}' and assignment_id is not null and topic_id is null order by practice_date desc, title limit 1")
OLD = sql(f"select title from practices where id='{P}'")
SHOWN = sql(f"select coalesce(t.name, p.title) from practices p left join sat_topics t on t.id = p.topic_id where p.id='{P}'")
AT = sql(f"select x.id from test_attempts x join practices p on p.assignment_id = x.assignment_id where p.id='{P}' and x.finished_at is not null limit 1")
ok(bool(P and AT), "есть практис из теста на сайте со сданной попыткой")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/results")
    sel = page.locator("#res-group")
    expect(sel).to_be_visible()
    sel.locator(f'[data-group="{G}"]').click()
    page.get_by_role("tab", name=re.compile("Practice Tests")).click()
    page.get_by_role("button", name=f"Изменить практис {SHOWN}", exact=True).click()
    dlg = page.get_by_role("dialog", name="Изменить практис")
    expect(dlg).to_be_visible()
    dlg.get_by_label("Название практиса").fill(NEW)
    dlg.get_by_label("Тема практиса").select_option(label="— без темы —")
    page.screenshot(path=E2E_DIR + "/shots/practice-edit.png")
    dlg.get_by_role("button", name="Сохранить").click()
    expect(dlg).to_be_hidden()
    expect(page.get_by_role("button", name=f"Изменить практис {NEW}")).to_be_visible()
    got = sql(f"select title || '|' || title_locked || '|' || coalesce(topic_id::text, '-') from practices where id='{P}'")
    ok(got == f"{NEW}|true|-", f"({got}) учитель переименовал практис и убрал тему, правка закреплена")
    sql(f"select public.sync_practice('{AT}')")
    ok(sql(f"select title from practices where id='{P}'") == NEW, "новая сдача теста не затирает правку")
    page.reload()
    page.locator(f'#res-group [data-group="{G}"]').click()
    page.get_by_role("tab", name=re.compile("Practice Tests")).click()
    page.get_by_role("button", name=f"Изменить практис {NEW}").click()
    dlg.get_by_role("button", name="Вернуть как в тесте").click()
    expect(dlg).to_be_hidden()
    sql(f"select public.sync_practice('{AT}')")
    ok(sql(f"select title || '|' || title_locked from practices where id='{P}'") == f"{OLD}|false", "«Вернуть как в тесте» — название снова из теста")
    token = json.loads(call("/auth/v1/token?grant_type=password", {"email": "timur@students.todayscholars.local", "password": "Stud-1234"})[1]).get("access_token")
    code, body = call("/rest/v1/rpc/practice_edit", {"p_practice": P, "p_title": "взлом", "p_topic": None, "p_date": None}, token)
    ok(code >= 400 and sql(f"select title from practices where id='{P}'") == OLD, "ученик практис не переименует")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E правка практисов: {len(results)} проверок пройдено")
