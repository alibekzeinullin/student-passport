"""E2E: менторство — Cambridge по сдачам, «Кем я хочу стать» (каталог, подтверждение ментором, входные тесты),
навыки с самооценкой и оценкой ментора, Activities и Honors (порядок, «сильное/среднее»), страница родителя.
После e2e_sat1 (Айлин — ученица менторства)."""
import json
import os
import ssl
import subprocess
import urllib.request
from datetime import date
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


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


def logout(page: Page):
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def tab(page: Page, name: str):
    page.get_by_role("navigation", name="Вкладки ученика").get_by_role("link", name=name).click()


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
        headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}", "content-type": "application/json", "prefer": "return=representation"},
        method=method,
    )
    try:
        r = urllib.request.urlopen(req, context=CTX)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


aylin = sql("select id from students where first_name='Айлин'")
ptoken = sql("select parent_access_token from students where first_name='Айлин'")
sql("delete from portfolio_items")
sql(
    f"update students set career='{{}}'::jsonb, skills='[]'::jsonb, test_scores = coalesce(test_scores,'{{}}'::jsonb) "
    f"|| '{{\\\"cambridgeTest\\\":14,\\\"cambridgeTestTarget\\\":22,\\\"cambridgeAttempts\\\":[{{\\\"id\\\":\\\"cam-first\\\",\\\"date\\\":\\\"2026-09-01\\\",\\\"score\\\":14}}]}}'::jsonb "
    f"where id='{aylin}'"
)
ok(sql(f"select test_scores->'cambridgeAttempts'->0->>'score' from students where id='{aylin}'") == "14", "подготовка: 1-я сдача Cambridge 14")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Ментор: новая сдача Cambridge
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(BASE + "/admin")
    page.goto(f"{BASE}/admin/students/{aylin}")
    tab(page, "Учёба")
    acad = page.locator("#sec-academic")
    expect(acad.get_by_text("1-я сдача · при поступлении")).to_be_visible()
    expect(acad.get_by_text("сентябрь 2026 г.")).to_be_visible()
    ok("сдаём 3 раза" not in acad.inner_text(), "нет подписи «сдаём 3 раза в год»")
    acad.get_by_role("button", name="+ Новая сдача").click()
    acad.get_by_label("Балл из 25").fill("18")
    acad.get_by_role("button", name="Сохранить").click()
    expect(acad.get_by_text("2-я сдача")).to_be_visible()
    expect(acad.get_by_text("+4")).to_be_visible()
    expect(acad.get_by_text("до цели осталось 4 балла")).to_be_visible()
    page.wait_for_timeout(800)
    ok(sql(f"select test_scores->>'cambridgeTest' from students where id='{aylin}'") == "18", "последний балл Cambridge = 18")
    ok(sql(f"select jsonb_array_length(test_scores->'cambridgeAttempts') from students where id='{aylin}'") == "2", "в базе 2 сдачи")
    acad.locator("div.sp-glass").filter(has_text="Cambridge Test").first.screenshot(path=E2E_DIR + "/shots/career-cambridge.png")

    # входные тесты
    tab(page, "Будущее")
    career = page.locator("#sec-career")
    career.get_by_role("button", name="Внести").click()
    career.get_by_label("MBTI").fill("intj")
    for letter, v in {"R": 64, "I": 82, "A": 51, "S": 40, "E": 35, "C": 28}.items():
        career.locator("label", has_text=f"({letter})").locator("input").fill(str(v))
    career.get_by_label("Ценности — топ-5 через запятую, по порядку").fill("Развитие, Свобода, Семья, Достижения, Помощь людям")
    career.get_by_label("Комментарий ментора").fill("Исследовательский склад, интерес к системам.")
    career.get_by_role("button", name="Сохранить").click()
    expect(career.get_by_text("INTJ", exact=True)).to_be_visible()
    expect(career.get_by_text("«Стратег»")).to_be_visible()
    expect(career.get_by_text("IRA", exact=True)).to_be_visible()
    page.wait_for_timeout(800)
    ok(sql(f"select career->'entrance'->>'mbti' from students where id='{aylin}'") == "INTJ", "входные тесты сохранены")
    logout(page)

    # 2. Ученица: направление из каталога, самооценка, Activities/Honors
    login(page, "aylin", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    tab(page, "Будущее")
    career = page.locator("#sec-career")
    career.get_by_role("button", name="+ Выбрать из каталога").click()
    expect(career.get_by_text("ваш Holland Code")).to_be_visible()
    career.get_by_role("button", name="Инженерия и технологии").click()
    card = career.get_by_role("button", name="Робототехника и мехатроника", exact=False).first
    expect(card.get_by_text("RIC · подходит")).to_be_visible()
    career.screenshot(path=E2E_DIR + "/shots/career-catalog.png")
    card.click()
    career.get_by_role("button", name="Точно хочу").click()
    expect(career.get_by_text("ждёт подтверждения ментора", exact=False)).to_be_visible()
    page.wait_for_timeout(800)
    ok(sql(f"select career->'directions'->0->>'status' from students where id='{aylin}'") == "pending", "направление ушло ментору (pending)")
    ok(career.get_by_role("button", name="Внести").count() == 0 and career.get_by_role("button", name="Изменить").count() == 0, "ученица не правит входные тесты")

    tab(page, "Будущее")
    skills = page.locator("#sec-skills")
    expect(skills.get_by_text("Технологии и ИИ")).to_be_visible()
    skills.get_by_role("button", name="Самооценка «ИИ-грамотность», 1-я: 3 из 5").click()
    page.wait_for_timeout(800)
    ok(sql(f"select e->>'self1' from students s, jsonb_array_elements(s.skills) e where s.id='{aylin}' and e->>'name'='ИИ-грамотность'") == "3", "самооценка навыка сохранена")
    ok(skills.locator("select").count() == 0, "ученица не ставит оценку ментора")

    tab(page, "Портфолио")
    acts = page.locator("#sec-activities")
    acts.get_by_role("button", name="+ Добавить").first.click()
    acts.get_by_label("Роль · 0/50").fill("Капитан команды")
    acts.get_by_label("Организация · 0/100").fill("Школьная сборная по футболу")
    acts.get_by_label("Что делали и чего добились · 0/150").fill("Тренировки 3 раза в неделю, 2-е место в городской лиге.")
    acts.get_by_role("button", name="9", exact=True).click()
    acts.get_by_role("button", name="Сохранить").click()
    expect(acts.get_by_text("Школьная сборная по футболу")).to_be_visible()
    acts.get_by_role("button", name="+ Добавить").first.click()
    acts.get_by_label("Роль · 0/50").fill("Основатель")
    acts.get_by_label("Организация · 0/100").fill("MindFlow")
    acts.get_by_role("button", name="Сохранить").click()
    expect(acts.get_by_text("MindFlow")).to_be_visible()
    acts.get_by_role("button", name="+ Добавить").nth(1).click()
    acts.get_by_label("Название награды · 0/100").fill("Призёр городского этапа олимпиады по информатике")
    acts.get_by_label("Уровень").select_option("regional")
    acts.get_by_role("button", name="Сохранить").click()
    expect(acts.get_by_text("Город / регион")).to_be_visible()
    ok(sql("select count(*) from portfolio_items where status='pending'") == "3", "3 записи ждут ментора")
    ok(sql("select kind from portfolio_items where title like 'Призёр%'") == "honor", "награда записана как Honors")

    # API: обходы
    tok = token("aylin@students.todayscholars.local", "Stud-1234")
    cur = json.loads(rest("GET", f"/rest/v1/students?id=eq.{aylin}&select=career,skills", tok)[1])[0]
    hacked = dict(cur["career"])
    hacked["directions"] = [dict(d, status="approved") for d in hacked["directions"]]
    code, _ = rest("PATCH", f"/rest/v1/students?id=eq.{aylin}", tok, {"career": hacked})
    ok(code >= 400, f"ученица не может сама подтвердить направление (HTTP {code})")
    code, _ = rest("PATCH", f"/rest/v1/students?id=eq.{aylin}", tok, {"career": dict(cur["career"], entrance={"mbti": "ENFP"})})
    ok(code >= 400, f"ученица не меняет входные тесты (HTTP {code})")
    sk = [dict(s, mentor1=5) if s["name"] == "ИИ-грамотность" else s for s in cur["skills"]]
    code, _ = rest("PATCH", f"/rest/v1/students?id=eq.{aylin}", tok, {"skills": sk})
    ok(code >= 400, f"ученица не ставит себе оценку ментора (HTTP {code})")
    hid = sql("select id from portfolio_items where kind='honor'")
    code, _ = rest("PATCH", f"/rest/v1/portfolio_items?id=eq.{hid}", tok, {"strength": "strong"})
    ok(sql(f"select coalesce(strength,'-') from portfolio_items where id='{hid}'") == "-", "ученица не ставит «сильное» сама")
    logout(page)

    # 3. Ментор: подтверждает направление и записи, ставит «сильное», оценку навыка
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(BASE + "/admin")
    page.goto(f"{BASE}/admin/students/{aylin}")
    tab(page, "Будущее")
    career = page.locator("#sec-career")
    expect(career.get_by_text("Ученик предложил", exact=False)).to_be_visible()
    career.get_by_role("button", name="Подтвердить").click()
    expect(career.get_by_text("Как менялся выбор")).to_be_visible()
    page.wait_for_timeout(800)
    ok(sql(f"select career->'directions'->0->>'status' from students where id='{aylin}'") == "approved", "ментор подтвердил направление")
    ok(sql(f"select jsonb_array_length(career->'history') from students where id='{aylin}'") == "1", "запись в истории выбора")

    tab(page, "Портфолио")
    acts = page.locator("#sec-activities")
    for _ in range(3):
        acts.get_by_role("button", name="Подтвердить").first.click()
        page.wait_for_timeout(600)
    ok(sql("select count(*) from portfolio_items where status='approved'") == "3", "ментор подтвердил 3 записи")
    acts.get_by_label("Оценка награды «Призёр городского этапа олимпиады по информатике»").select_option("strong")
    page.wait_for_timeout(800)
    ok(sql(f"select strength from portfolio_items where id='{hid}'") == "strong", "ментор отметил награду как сильную")

    tab(page, "Будущее")
    skills = page.locator("#sec-skills")
    skills.get_by_label("Оценка ментора «ИИ-грамотность», 1-я").select_option("4")
    page.wait_for_timeout(800)
    ok(sql(f"select e->>'mentor1' from students s, jsonb_array_elements(s.skills) e where s.id='{aylin}' and e->>'name'='ИИ-грамотность'") == "4", "ментор поставил оценку навыку")
    page.locator("#sec-career").screenshot(path=E2E_DIR + "/shots/career-admin.png")
    page.locator("#sec-skills").screenshot(path=E2E_DIR + "/shots/career-skills-admin.png")
    logout(page)

    # 4. Ученица меняет порядок подтверждённых записей
    login(page, "aylin", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    tab(page, "Портфолио")
    acts = page.locator("#sec-activities")
    first_before = sql("select title from portfolio_items where kind='activity' order by sort, created_at limit 1")
    acts.get_by_role("button", name="Ниже по приоритету").first.click()
    page.wait_for_timeout(1200)
    first_after = sql("select title from portfolio_items where kind='activity' order by sort, created_at limit 1")
    ok(first_before != first_after, f"порядок поменялся ({first_before} → {first_after})")
    ok(sql("select count(*) from portfolio_items where status='approved'") == "3", "после перестановки записи остались подтверждёнными")
    expect(acts.get_by_text("сильное")).to_be_visible()
    tab(page, "Будущее")
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator("#sec-career").screenshot(path=E2E_DIR + "/shots/career-student-phone.png")
    page.set_viewport_size({"width": 1366, "height": 900})
    logout(page)

    # 5. Родитель
    page.goto(f"{BASE}/parent/{ptoken}")
    tab(page, "Будущее")
    expect(page.locator("#sec-career").get_by_text("Инженерия и технологии").first).to_be_visible()
    tab(page, "Портфолио")
    expect(page.locator("#sec-activities").get_by_text("сильное")).to_be_visible()
    tab(page, "Учёба")
    expect(page.get_by_text("2-я сдача")).to_be_visible()
    ok(page.get_by_role("button", name="Подтвердить").count() == 0, "родитель только смотрит")
    page.screenshot(path=E2E_DIR + "/shots/career-parent.png", full_page=True)
    ok(not errors, f"нет ошибок JS: {errors[:3]}")
    browser.close()

print(f"\nE2E: {len(results)} проверок пройдено")
