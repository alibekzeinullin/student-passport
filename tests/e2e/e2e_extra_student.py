"""E2E: доп. занятие, которому куратор поставил время, видно ученику в расписании (без комментария учителя). После e2e_sat1–12."""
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
CREATOR = sql("select id from auth.users where email like 'erlan.saparov%'")
sql("delete from sat_extra_requests")
sql(f"insert into sat_extra_requests (group_id, student_ids, comment, status, scheduled_at, created_by) values ('{G}', array['{TIMUR}']::uuid[], 'тупит в процентах', 'scheduled', ((current_date + 1)::timestamp + time '15:00') at time zone 'Asia/Almaty', '{CREATOR}')")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1100}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.goto(BASE + "/dashboard/schedule")
    page.get_by_role("tab", name="Неделя").click()
    try:
        expect(page.get_by_text(re.compile("^Доп. занятие")).first).to_be_visible(timeout=5000)
    except AssertionError:
        page.get_by_role("button", name="Вперёд").click()
    row = page.locator("[data-event=extra]", has_text="Доп. занятие").first
    expect(row).to_be_visible()
    expect(row).to_contain_text("15:00–16:00")
    expect(row).to_contain_text("лично для вас")
    ok(True, "ученик видит доп. занятие со временем")
    ok(page.get_by_text("тупит в процентах").count() == 0, "комментарий учителя ученику не виден")
    page.screenshot(path=E2E_DIR + "/shots/extra-student.png", full_page=True)
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E доп. занятие у ученика: {len(results)} проверок пройдено")
