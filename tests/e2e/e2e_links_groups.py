"""E2E: полезные ссылки для выбранных групп. Учитель SAT отмечает «только SAT-3A» — ученик SAT-3B её не видит
(и через API тоже), «все группы» — видят все. После e2e_sat1–12."""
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


def titles(tok: str) -> list[str]:
    req = urllib.request.Request(API + "/rest/v1/useful_links?select=title&course_id=eq.sat", headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}"})
    return [r["title"] for r in json.loads(urllib.request.urlopen(req, context=CTX).read())]


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


sql("delete from useful_links where course_id='sat'")
# Дария переходит в SAT-3A — ученик другой группы
A_LOGIN = "dariya.satova"
sql("update enrollments e set group_id = (select id from groups where name='SAT-3A') from profiles p join auth.users u on u.id=p.id where p.student_id=e.student_id and u.email like 'dariya.satova@%' and e.ends_on is null and e.course_id='sat'")
ok(sql("select g.name from enrollments e join groups g on g.id=e.group_id join profiles p on p.student_id=e.student_id join auth.users u on u.id=p.id where u.email like 'dariya.satova@%' and e.ends_on is null") == "SAT-3A", "ученица в SAT-3A")
sql(f"update auth.users set encrypted_password=crypt('Stud-A-1234', gen_salt('bf')), raw_user_meta_data = raw_user_meta_data - 'must_change_password' where email like '{A_LOGIN}@%'")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1400, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/sat-links")
    # 1. только SAT-3A
    page.get_by_role("button", name="+ Добавить ссылку").click()
    page.locator("#ln-title").fill("E2E только 3A")
    page.locator("#ln-url").fill("https://example.com/3a")
    expect(page.get_by_role("button", name="✓ Все группы")).to_be_visible()
    page.get_by_role("button", name="SAT-3A").click()
    expect(page.get_by_role("button", name="Все группы", exact=True)).to_be_visible()
    page.get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("видят: SAT-3A")).to_be_visible()
    # 2. всем
    page.get_by_role("button", name="+ Добавить ссылку").click()
    page.locator("#ln-title").fill("E2E для всех")
    page.locator("#ln-url").fill("https://example.com/all")
    page.get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("видят все группы")).to_be_visible()
    ok(sql("select count(*) from useful_links where title='E2E только 3A' and cardinality(group_ids)=1") == "1", "ссылка сохранена с группой SAT-3A")
    page.screenshot(path=E2E_DIR + "/shots/links-groups.png", full_page=True)
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")

    # 3. ученик SAT-3B видит только «для всех»
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.goto(BASE + "/links")
    page.get_by_role("tab", name="SAT").click()
    expect(page.get_by_role("link", name="E2E для всех")).to_be_visible()
    ok(page.get_by_role("link", name="E2E только 3A").count() == 0, "ученик другой группы ссылку для SAT-3A не видит")
    ok(page.get_by_text("видят:").count() == 0, "ученику не показывается, каким группам видна ссылка")
    browser.close()

tt = token("timur@students.todayscholars.local", "Stud-1234")
ok("E2E только 3A" not in titles(tt), "и через API ссылка для другой группы не отдаётся")
ta = token(f"{A_LOGIN}@students.todayscholars.local", "Stud-A-1234")
got = titles(ta)
ok("E2E только 3A" in got and "E2E для всех" in got, "ученик SAT-3A видит обе ссылки")
ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
print(f"\nE2E ссылки по группам: {len(results)} проверок пройдено")
