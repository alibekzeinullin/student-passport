"""E2E: лимит возможностей — ученик держит в работе не больше 5 (ментор меняет лимит), что добавил ментор — не считается."""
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





SHOTS = E2E_DIR + "/shots"
AYLIN = sql("select id from students where first_name='Айлин'")
sql(f"delete from student_deadlines where student_id='{AYLIN}'")
sql(f"update students set opportunity_limit=5 where id='{AYLIN}'")
# opportunities for the feed: future dated, visible competitions
opps = subprocess.run(["su", "postgres", "-c", "psql -d e2e -tAc \"select id from opportunities where not hidden and program_type='competition' order by id limit 8\""], capture_output=True, text=True).stdout.split()
ok(len(opps) >= 7, "в ленте есть возможности")
ta = token("aylin@students.todayscholars.local", "Stud-1234")
def add(oid, tok=ta, admin=False):
    return rest("POST", "/rest/v1/student_deadlines", tok, {"student_id": AYLIN, "title": oid, "category": "olympiad", "due_date": "2030-01-01", "opportunity_id": oid, "created_by_admin": admin})
for oid in opps[:5]:
    code, body = add(oid)
    ok(code in (200, 201), f"ученица выбрала {oid}")
code, body = add(opps[5])
ok(code >= 400 and "OPPORTUNITY_LIMIT" in body, "шестая сверх лимита — отказ базы")
code, body = rest("PATCH", f"/rest/v1/students?id=eq.{AYLIN}", ta, {"opportunity_limit": 20})
ok(code >= 400 or sql(f"select opportunity_limit from students where id='{AYLIN}'") == "5", "ученица не поднимает себе лимит")
# отказ/подача освобождает место; повторное «в работу» снова проверяется
first = sql(f"select id from student_deadlines where student_id='{AYLIN}' order by created_at limit 1")
code, _ = rest("PATCH", f"/rest/v1/student_deadlines?id=eq.{first}", ta, {"status": "submitted"})
ok(code in (200, 204), "подала — место освободилось")
code, body = add(opps[5])
ok(code in (200, 201), "теперь можно выбрать новую")
code, body = rest("PATCH", f"/rest/v1/student_deadlines?id=eq.{first}", ta, {"status": "planned"})
ok(code >= 400 and "OPPORTUNITY_LIMIT" in body, "вернуть в работу сверх лимита нельзя")
# ментор добавляет сверх лимита — можно, и это не считается
tadm = token("alibek@students.todayscholars.local", "Admin-1234")
code, body = add(opps[6], tadm, True)
ok(code in (200, 201), "ментор добавляет сверх лимита")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    login(page, "aylin", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.goto(BASE + "/opportunities")
    expect(page.get_by_role("status").filter(has_text="В работе 5 из 5")).to_be_visible()
    expect(page.get_by_text("Лимит возможностей — сначала заверши одну из выбранных").first).to_be_visible()
    ok(page.get_by_role("button", name="В мои дедлайны").count() == 0, "кнопки выбора скрыты при лимите")
    page.screenshot(path=f"{SHOTS}/opp-limit-student.png")
    logout(page)

    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(f"{BASE}/admin/students/{AYLIN}")
    expect(page.get_by_text("5 из 5")).to_be_visible()
    page.get_by_label("Лимит возможностей").select_option("7")
    page.wait_for_timeout(1500)
    ok(sql(f"select opportunity_limit from students where id='{AYLIN}'") == "7", "ментор поднял лимит до 7")
    logout(page)

    login(page, "aylin", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.goto(BASE + "/opportunities")
    expect(page.get_by_role("status").filter(has_text="В работе 5 из 7")).to_be_visible()
    page.get_by_role("button", name="В мои дедлайны").first.click()
    page.get_by_role("button", name="Добавить в мои дедлайны").click()
    expect(page.get_by_role("status").filter(has_text="В работе 6 из 7")).to_be_visible()
    logout(page)

    ok(not errors, "без ошибок на страницах: " + "; ".join(errors[:3]))
    browser.close()

print(f"E2E лимит возможностей: {len(results)} проверок пройдено")
