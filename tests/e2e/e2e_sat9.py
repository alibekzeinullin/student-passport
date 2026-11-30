"""E2E: SAT этап 7 — учитель и куратор создают группы и правят свои; руководитель и старший — как раньше.
После e2e_sat1–3 (Ерлан — учитель, Дана — куратор)."""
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



for email, pw in [("erlan.saparov", "Erlan-New-2026"), ("dana.erlanova", "Dana-New-2026")]:
    subprocess.run(["su", "postgres", "-c", f"psql -d e2e -qc \"update auth.users set encrypted_password=crypt('{pw}', gen_salt('bf')), raw_user_meta_data = raw_user_meta_data - 'must_change_password' where email like '{email}%'\""])
sql("delete from groups where name in ('SAT-E1', 'SAT-E1 вечер', 'SAT-D1')")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Учитель создаёт группу и становится её учителем
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/groups")
    ok(page.get_by_role("button", name="+ Поток").count() == 0, "поток учитель не создаёт")
    page.get_by_role("button", name="+ Группа").click()
    page.locator("#gf-name").fill("SAT-E1")
    page.get_by_role("button", name=re.compile("Создать")).click()
    expect(page.get_by_text("Группа «SAT-E1» создана")).to_be_visible()
    gid = sql("select id from groups where name='SAT-E1'")
    erlan = sql("select id from auth.users where email like 'erlan%'")
    ok(sql(f"select role from group_staff where group_id='{gid}' and user_id='{erlan}' and ends_on is null") == "teacher", "создатель — учитель новой группы")
    card = page.locator("section", has=page.get_by_role("button", name=re.compile("^SAT-E1")))
    expect(card.get_by_text("моя группа")).to_be_visible()
    card.get_by_role("button", name=re.compile("^SAT-E1")).click()
    # правит название
    page.wait_for_timeout(800)
    ok(card.get_by_text("Учитель и куратор").count() == 1, "в своей группе видно назначение учителей и кураторов")
    ok(card.get_by_text("Настройки группы").count() == 1, "в своей группе видны настройки")
    card.get_by_text("Настройки группы").click()
    card.get_by_label("Название").fill("SAT-E1 вечер")
    card.get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("Группа сохранена")).to_be_visible()
    # чужая группа — без настроек
    other = page.locator("section", has=page.get_by_role("button", name=re.compile("^SAT-3A")))
    if other.count():
        other.get_by_role("button", name=re.compile("^SAT-3A")).first.click()
        page.wait_for_timeout(600)
        ok(other.get_by_text("Настройки группы").count() == 0, "чужую группу учитель не правит")
    te = token("erlan.saparov@students.todayscholars.local", "Erlan-New-2026")
    ok(sql(f"select name from groups where id='{gid}'") == "SAT-E1 вечер", "учитель переименовал свою группу")
    other_id = sql("select id from groups where name='SAT-3A'")
    if other_id:
        rest("PATCH", f"/rest/v1/groups?id=eq.{other_id}", te, {"name": "взлом"})
        ok(sql(f"select name from groups where id='{other_id}'") == "SAT-3A", "чужую группу не переименовать")
    # Расписание: в «Мои» только свои занятия; во «Все группы» — цвета учителей
    page.goto(BASE + "/admin/lessons")
    expect(page.get_by_role("heading", name="Расписание")).to_be_visible()
    page.wait_for_timeout(1200)
    titles = page.locator("button[title^='Ведёт:']").evaluate_all("els => els.map(e => e.title)")
    ok(all("Ерлан" in t for t in titles), f"в «Мои» только занятия Ерлана ({len(titles)})")
    page.get_by_role("button", name="Все группы").click()
    expect(page.get_by_label("Цвета учителей")).to_be_visible()
    others = page.locator("button[title^='Ведёт:']").evaluate_all("els => els.map(e => e.title)")
    ok(len(others) >= len(titles), "во «Все группы» видны и чужие занятия, с цветом учителя")
    code, _ = rest("DELETE", f"/rest/v1/groups?id=eq.{gid}", te)
    ok(sql(f"select count(*) from groups where id='{gid}'") == "1", "удалить группу учитель не может")
    logout(page)

    # 2. Куратор создаёт группу и становится её куратором
    td = token("dana.erlanova@students.todayscholars.local", "Dana-New-2026")
    code, body = rest("POST", "/rest/v1/groups", td, {"course_id": "sat", "name": "SAT-D1"})
    did = sql("select id from groups where name='SAT-D1'")
    dana = sql("select id from auth.users where email like 'dana%'")
    ok(bool(did) and sql(f"select role from group_staff where group_id='{did}' and user_id='{dana}'") == "curator", "куратор создал группу и стал её куратором")

    ok(not errors, f"нет ошибок JS: {errors[:3]}")
    browser.close()

print(f"E2E SAT этап 7: {sum(1 for r in results if r.startswith('ok'))} проверок пройдено")
