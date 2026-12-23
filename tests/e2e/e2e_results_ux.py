"""E2E: «Результаты» кнопками групп, класс/школа, даты моков и SAT; понятная «зона риска» (23 дек 2026).
Свои группы UXA/UXB, после себя убирает (E2E_KEEP=1 — оставить). После e2e_sat1–2."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
BASE = "http://localhost:3000"
SHOTS = os.environ.get("E2E_DIR", ".") + "/shots"
results: list[str] = []


def sql(q: str) -> str:
    r = subprocess.run(["su", "postgres", "-c", "psql -d e2e -tA -v ON_ERROR_STOP=1"], input=q, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr)
    return r.stdout.strip()


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


CLEAN = "delete from students where email like 'ux-%@students.todayscholars.local'; delete from groups where name in ('UXA','UXB'); delete from mocks where title like 'UX Mock%';"
sql(CLEAN)
G = "(select id from groups where name='{}')"
S = "(select id from students where email='ux-{}@students.todayscholars.local')"
ST = "(select stream_id from groups where name='UXA')"
q = ["insert into groups (name, stream_id, course_id) select n, stream_id, 'sat' from groups, unnest(array['UXA','UXB']) n where name='SAT-3B';"]
people = [("Адия", "UXA", "10/12", "НИШ IB", 1400), ("Арман", "UXA", "10/11", "БИЛ", 1450), ("Дана", "UXA", "11/11", "?", 1500), ("Тимур", "UXB", "10/11", "РФМШ", None), ("Амина", "UXB", "10/11", "БИЛ", None)]
for i, (name, g, cl, sch, aim) in enumerate(people):
    q.append(f"insert into students (first_name, last_name, email, class_name, school) values ('{name}', 'Юксов', 'ux-{i}@students.todayscholars.local', '{cl}', '{sch}');")
    q.append(f"insert into enrollments (student_id, course_id, group_id, starts_on, target_score, sat_date) values ({S.format(i)}, 'sat', {G.format(g)}, current_date - 40, {aim or 'null'}, '2027-03-06');")
q.append(f"insert into mocks (stream_id, title, mock_date, kind, created_at) values ({ST}, 'UX Mock 1 · BB 1', current_date - 20, 'full', now() - interval '20 days'), ({ST}, 'UX Mock 2 · BB 2', null, 'full', now() - interval '6 days');")
for i, a, b in [(0, (520, 540), (500, 500)), (1, (600, 600), (620, 640)), (2, (550, 560), (560, 570))]:
    for m, (v, mt) in ((1, a), (2, b)):
        q.append(f"insert into mock_results (mock_id, student_id, verbal, math) select id, {S.format(i)}, {v}, {mt} from mocks where title like 'UX Mock {m} %';")
for ago, title, tm, topic in [(4, "Verbal", "17:00", "Boundaries"), (2, "Math", "18:40", "Circles")]:
    q.append(f"insert into lessons (group_id, lesson_date, starts_at, title, topic) values ({G.format('UXA')}, current_date - {ago}, '{tm}', '{title}', '{topic}');")
    for i in range(3):
        q.append(f"insert into lesson_marks (lesson_id, student_id, attendance) select id, {S.format(i)}, '{'absent' if i == 0 else 'present'}' from lessons where group_id={G.format('UXA')} and title='{title}' and lesson_date=current_date - {ago};")
q.append(f"insert into sat_official_results (student_id, exam_date, verbal, math) values ({S.format(1)}, '2026-12-05', 600, 610);")
sql("\n".join(q))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile(r"/admin"))

    # 1. Зона риска: что именно случилось
    page.goto(BASE + "/admin/lessons")
    att = page.get_by_label("Требует внимания")
    adia = att.locator("li", has_text="Юксов Адия").filter(has_text="подряд")
    expect(adia).to_be_visible()
    t = adia.inner_text()
    ok("Verbal (Boundaries)" in t and "Math (Circles)" in t, "видно, какие занятия пропущены и с какой темой")
    ok("2 занятия подряд" in t and "UX Mock 2: 1000 — на 60 ниже, чем UX Mock 1 (1060). Verbal −20, Math −40" in t, "видно, какой мок упал, на сколько и по какому предмету")
    ok("нет" not in t.lower().split("math")[0], "у ученика — только его причины")
    uxb = att.locator("li", has_text="UXB")
    ok(uxb.count() == 1 and "у всей группы нет цели (2 ученика)" in uxb.inner_text(), "нет цели у всей группы — одной строкой")
    att.screenshot(path=SHOTS + "/risk.png")
    adia.get_by_role("link").click()

    # 2. По ссылке открыта нужная группа и карточка ученика
    page.wait_for_url(re.compile("/admin/results"))
    groups = page.locator("#res-group")
    expect(groups.get_by_role("button", name="UXA", exact=True)).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#student-full")).to_contain_text("Юксов Адия")
    ok(True, "из зоны риска открывается группа и карточка ученика")

    # 3. Таблица
    groups.get_by_role("button", name="UXA", exact=True).click()
    ok(page.get_by_role("tab", name="Смотреть").count() == 1 and page.get_by_role("tab", name="Внести").count() == 1, "вкладки «Смотреть» и «Внести»")
    table = page.locator("table").first
    expect(table.get_by_role("columnheader", name="Student")).to_be_visible()
    expect(table.get_by_text("10/12 · НИШ IB")).to_be_visible()
    ok("?" not in table.locator("tbody tr", has_text="Юксов Дана").inner_text(), "класс и школа под именем, «?» не показываем")
    arman = table.locator("tbody tr", has_text="Юксов Арман").inner_text()
    ok("5 дек" in arman and "SAT 6 мар" in arman, "дата официального SAT и дата, когда сдаёт")
    page.screenshot(path=SHOTS + "/results-ux.png", full_page=True)
    head = table.locator("th", has_text="UX Mock 2")
    head.get_by_role("button", name="+ дата").click()
    head.get_by_label("Дата: UX Mock 2 · BB 2").fill("2026-12-20")
    head.get_by_label("Дата: UX Mock 2 · BB 2").press("Enter")
    expect(head.get_by_role("button", name="20 дек.")).to_be_visible()
    ok(sql("select mock_date from mocks where title like 'UX Mock 2%'") == "2026-12-20", "дата мока ставится прямо в таблице")

    # 4. Все группы
    groups.get_by_role("button", name="Все группы").click()
    expect(page.get_by_role("heading", name="UXA", exact=True)).to_be_visible()
    expect(page.get_by_role("heading", name="UXB", exact=True)).to_be_visible()
    ok(page.get_by_role("tablist", name="Вид результатов").count() == 1, "«Все группы»: таблицы друг под другом, вкладки общие")
    page.screenshot(path=SHOTS + "/results-all.png", full_page=True)
    page.get_by_role("tab", name="Attendance & HW").click()
    expect(page.get_by_text("Юксов Дана")).to_be_visible()
    ok(True, "Attendance & HW работает и во «Все группы»")
    ok(not errors, f"без ошибок на странице {errors[:2]}")
    browser.close()

if not os.environ.get("E2E_KEEP"):
    sql(CLEAN)
print(f"E2E результаты и зона риска: {len(results)} проверок пройдено")
