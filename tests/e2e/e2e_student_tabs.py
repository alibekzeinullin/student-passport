"""E2E: вкладки карточки ученика — ментор, ученик, родитель; старые адреса; перенос «Академической активности»
в Activities/Honors; короткое меню. После e2e_sat1 (Айлин — менторство, Тимур — менторство и SAT)."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(E2E_DIR, "..", ".."))
BASE = "http://localhost:3000"
results: list[str] = []


def psql(q: str) -> str:
    r = subprocess.run(["su", "postgres", "-c", "psql -d e2e -tA -v ON_ERROR_STOP=1"], input=q, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr)
    return r.stdout.strip()


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


def login(page: Page, name: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(name)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


def logout(page: Page):
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def tabs(page: Page):
    return page.get_by_role("navigation", name="Вкладки ученика")


aylin = psql("select id from students where first_name='Айлин'")
ptoken = psql("select parent_access_token from students where first_name='Айлин'")
psql("delete from portfolio_items")
psql(f"""update students set academic_activities='[
 {{"id":"a1","name":"Math Olympiad ","type":"Олимпиада","status":"Завершено","result":"2 место"}},
 {{"id":"a2","name":"Скалолазание","type":"Другое","status":"В процессе","result":""}},
 {{"id":"a3","name":"Будущий конкурс","type":"Конкурс","status":"В планах","result":""}},
 {{"id":"a4","name":"","type":"Хакатон","status":"Завершено","result":""}}]' where id='{aylin}'""")
mig = open(REPO + "/supabase/migration-academic-to-honors.sql").read()
psql(mig)
psql(mig)
ok(psql("select string_agg(kind||':'||title||':'||status, '|' order by kind desc) from portfolio_items") == "honor:Math Olympiad — 2 место:approved|activity:Скалолазание:approved",
   "перенос: завершённая олимпиада → Honors, кружок → Activities, план и пустая не перенесены, повтор не дублирует")
ok(psql(f"select jsonb_array_length(academic_activities) from students where id='{aylin}'") == "4", "старые записи остались в базе")
psql(f"delete from student_deadlines where title='E2E Science Cup'")
psql(f"insert into student_deadlines (student_id, title, category, due_date, status, result) values ('{aylin}', 'E2E Science Cup', 'olympiad', current_date - 5, 'submitted', 'prize')")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Ментор
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(BASE + "/admin")
    menu = page.get_by_role("navigation", name="Разделы")
    labels = [t.strip() for t in menu.locator("> a").all_inner_texts()]
    ok(labels == ["Ученики", "Посещаемость", "Домашка", "Эссе", "Отчёты", "Возможности"], f"меню ментора: {labels}")
    menu.get_by_role("link", name="Отчёты").click()
    page.get_by_role("navigation", name="Отчёты").get_by_role("link", name="Сводка по группе").click()
    page.wait_for_url(BASE + "/admin/summary")
    expect(menu.get_by_role("link", name="Отчёты")).to_have_attribute("aria-current", "page")
    page.screenshot(path=E2E_DIR + "/shots/tabs-reports-switch.png")
    page.goto(f"{BASE}/admin/students/{aylin}")
    for name in ["Обзор", "Встречи", "Учёба", "Будущее", "Портфолио", "Эссе", "Отчёты"]:
        tabs(page).get_by_role("link", name=name).click()
        expect(tabs(page).get_by_role("link", name=name)).to_have_attribute("aria-current", "page")
        page.wait_for_timeout(1500)
        page.screenshot(path=f"{E2E_DIR}/shots/tabs-admin-{name}.png")
        h = page.evaluate("document.documentElement.scrollHeight")
        w = page.evaluate("document.documentElement.scrollWidth")
        print(f"     {name}: высота {h}px, ширина {w}px")
        ok(w <= 1366, f"«{name}»: ничего не вылезает по ширине")
    tabs(page).get_by_role("link", name="Встречи").click()
    page.get_by_role("button", name="+ Новая встреча").click()
    page.get_by_label("Что обсудили").fill("Черновик не должен пропасть")
    tabs(page).get_by_role("link", name="Учёба").click()
    tabs(page).get_by_role("link", name="Встречи").click()
    expect(page.get_by_label("Что обсудили")).to_have_value("Черновик не должен пропасть")
    ok(True, "недописанный отчёт о встрече не пропадает при переходе между вкладками")
    for old, want in [("vision", "future#sec-vision"), ("works", "portfolio#sec-works"), ("portfolio", "portfolio#sec-activities")]:
        page.goto(f"{BASE}/admin/students/{aylin}/{old}")
        page.wait_for_url(f"{BASE}/admin/students/{aylin}?tab={want}")
    page.goto(f"{BASE}/admin/students/{aylin}#sec-books")
    page.wait_for_url(f"{BASE}/admin/students/{aylin}?tab=study#sec-books")
    expect(page.locator("#sec-books")).to_be_in_viewport()
    ok(True, "старые адреса и якоря открывают нужную вкладку")
    logout(page)

    # 2. Ученица
    login(page, "aylin", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    ok(tabs(page).get_by_role("link", name="Отчёты").count() == 0, "у ученицы нет вкладки «Отчёты»")
    page.get_by_role("region", name="Что нужно сделать").get_by_role("link", name=re.compile("цел")).first.click()
    page.wait_for_url(re.compile(r"\?tab=future#sec-vision$"))
    expect(page.locator("#sec-vision")).to_be_in_viewport()
    ok(True, "«Что нужно сделать» ведёт на нужную вкладку")
    vision = page.locator("#sec-vision")
    ok(vision.get_by_text("Академические цели").count() > 0 and vision.get_by_text("Личное развитие и Soft Skills").count() == 0 and vision.get_by_text("Внеклассная активность и достижения").count() == 0, "в Vision Map нет разделов, которые есть в «Навыках» и Activities")
    vision.screenshot(path=E2E_DIR + "/shots/vision-student.png")
    page.goto(BASE + "/dashboard/essays")
    page.wait_for_url(re.compile(r"\?tab=essays"))
    expect(page.locator("#essays")).to_be_visible()
    tabs(page).get_by_role("link", name="Портфолио").click()
    acts = page.locator("#sec-activities")
    sug = acts.get_by_role("listitem").filter(has_text="Из «Возможностей»: E2E Science Cup")
    sug.get_by_role("button", name="Добавить").click()
    acts.get_by_role("button", name="Сохранить").click()
    expect(sug).to_have_count(0)
    ok(psql("select kind||':'||status from portfolio_items where title like 'E2E Science Cup%'") == "honor:pending", "олимпиада с результатом предложена в Honors и ушла ментору")
    page.evaluate("() => { window.print = () => { window.__printed = document.querySelector('[aria-label=\"Портфолио для печати\"]').innerText || document.querySelector('[aria-label=\"Портфолио для печати\"]').textContent } }")
    page.get_by_role("button", name="Скачать PDF").click()
    page.wait_for_function("() => window.__printed")
    text = page.evaluate("() => window.__printed")
    ok("Math Olympiad — 2 место" in text and "Скалолазание" in text, "в PDF портфолио — подтверждённые записи")
    page.emulate_media(media="print")
    page.pdf(path=E2E_DIR + "/shots/tabs-portfolio.pdf")
    page.emulate_media(media="screen")
    page.set_viewport_size({"width": 390, "height": 844})
    for name in ["Обзор", "Учёба", "Будущее", "Портфолио"]:
        tabs(page).get_by_role("link", name=name).click()
        page.wait_for_timeout(900)
        page.screenshot(path=f"{E2E_DIR}/shots/tabs-phone-{name}.png")
        ok(page.evaluate("document.documentElement.scrollWidth") <= 390, f"телефон, «{name}»: нет горизонтальной прокрутки")
    page.set_viewport_size({"width": 1366, "height": 900})
    logout(page)

    # 3. Ученик с двумя курсами: ссылка на вкладку важнее последнего курса
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    page.goto(BASE + "/dashboard?tab=essays")
    expect(page.get_by_role("tab", name="Менторство")).to_have_attribute("aria-selected", "true")
    page.get_by_role("tab", name="SAT").click()
    page.wait_for_url(BASE + "/dashboard")
    expect(page.get_by_role("tab", name="SAT")).to_have_attribute("aria-selected", "true")
    ok(True, "менторство и SAT переключаются, ссылка на вкладку работает")
    logout(page)

    # 4. Родитель
    page.goto(f"{BASE}/parent/{ptoken}#essays")
    page.wait_for_url(f"{BASE}/parent/{ptoken}?tab=essays#essays")
    expect(page.locator("#essays")).to_be_visible()
    for name in ["Обзор", "Встречи", "Учёба", "Будущее", "Портфолио", "Отчёты"]:
        tabs(page).get_by_role("link", name=name).click()
        page.wait_for_timeout(1200)
        page.screenshot(path=f"{E2E_DIR}/shots/tabs-parent-{name}.png")
    ok(page.get_by_text("E2E Science Cup — призёр").count() == 0, "родитель не видит неподтверждённую награду")
    page.get_by_role("link", name=re.compile("^Student Profile")).click()
    page.wait_for_url(f"{BASE}/parent/{ptoken}/profile")
    page.get_by_role("link", name="← К ученику").click()
    page.wait_for_url(f"{BASE}/parent/{ptoken}?tab=reports")
    ok(True, "отчёт открывается и возвращает во вкладку «Отчёты»")
    ok(not errors, f"нет ошибок JS: {errors[:3]}")
    browser.close()

print(f"E2E вкладки: {len(results)} проверок пройдено")
