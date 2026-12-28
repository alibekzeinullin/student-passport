"""E2E: черновики между страницами, HW по предметам, прогресс частичных моков, отчёты office hours куратора (28 дек 2026). После e2e_sat1–12."""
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


def login(page, name, password):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(name)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile("/admin"))


def go(page, item):
    page.get_by_role("navigation", name="Разделы").get_by_role("link", name=item, exact=True).click()


T = "(select id from students where first_name='Тимур')"
G = sql("select id from groups where name='SAT-3B'")
CLEAN = """delete from sat_session_reports where topic like 'E2E%'; delete from lessons where topic like 'E2E-PR%' or title like 'E2E-PR%';
delete from mocks where title like 'E2E-PR%'; delete from staff_tasks where title like 'E2E%';"""
EN = f"student_id = {T} and group_id = '{G}' and ends_on is null"
START = sql(f"select starts_on from enrollments where {EN}")
sql(CLEAN)
sql(f"update enrollments set starts_on = current_date - 30 where {EN}")
for ago, title, hw in ((3, "Verbal", "none"), (3, "Math", "done"), (2, "Verbal", "done"), (2, "Math", "done")):
    sql(f"""insert into lessons (group_id, lesson_date, starts_at, title, topic) values ('{G}', current_date - {ago}, '{'06:10' if title == 'Verbal' else '07:10'}', '{title}', 'E2E-PR {title} {ago}');
    insert into lesson_marks (lesson_id, student_id, attendance, homework) select id, {T}, 'present', '{hw}' from lessons where topic = 'E2E-PR {title} {ago}';""")
want = sql(f"""select string_agg(p::text, ',' order by s desc) from (select l.title s, round(100 * avg(case m.homework when 'done' then 1 when 'partial' then .5 else 0 end)) p from lesson_marks m join lessons l on l.id = m.lesson_id
 where student_id = {T} and m.homework is not null and l.kind = 'lesson' and l.status = 'planned' and l.title in ('Verbal', 'Math') group by 1) x""")
for i, (v, m) in enumerate(((500, "null"), (560, "600"), (540, "null"))):
    sql(f"""insert into mocks (stream_id, title, mock_date, kind) select stream_id, 'E2E-PR {i + 1}', current_date - {30 - i}, 'partial' from groups where id = '{G}';
    insert into mock_results (mock_id, student_id, verbal, math) select id, {T}, {v}, {m} from mocks where title = 'E2E-PR {i + 1}';""")
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, kind) values ('{G}', current_date - 1, '05:00', 90, 'E2E-PR вопросы', 'office_hours')")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    errors: list[str] = []

    # 1. Учитель: задача, комментарий, отметки — ничего не пропадает
    page = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="ru-RU").new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    login(page, "erlan.saparov", "Erlan-New-2026")
    ok(page.get_by_role("navigation", name="Разделы").get_by_role("link", name="Office hours").count() == 0, "учителю вкладка Office hours не нужна")
    go(page, "Задачи")
    page.get_by_role("button", name="+ Задача").click()
    page.get_by_label("Что сделать").fill("E2E черновик")
    page.get_by_label("Подробности").fill("посмотреть баллы")
    page.get_by_label("Важность").select_option("urgent")
    go(page, "Результаты")
    page.locator(f'#res-group [data-group="{G}"]').click()
    page.get_by_role("button", name="Ахметов Тимур").first.click()
    page.get_by_label("Комментарий", exact=True).fill("недописанный комментарий")
    go(page, "Задачи")
    expect(page.get_by_label("Что сделать")).to_have_value("E2E черновик")
    ok(page.get_by_label("Подробности").input_value() == "посмотреть баллы" and page.get_by_label("Важность").input_value() == "urgent", "недописанная задача на месте")
    go(page, "Результаты")
    expect(page.get_by_label("Комментарий", exact=True)).to_have_value("недописанный комментарий")
    ok(True, "в «Результатах» та же группа, ученик и текст комментария")
    page.reload()
    expect(page.get_by_label("Комментарий", exact=True)).to_have_value("недописанный комментарий")
    ok(True, "и после обновления страницы")

    # 2. HW отдельно по предметам
    page.get_by_role("button", name="Ахметов Тимур").first.click()
    row = page.locator("tbody tr", has_text="Ахметов Тимур").first
    cells = row.locator("td")
    got = f"{cells.nth(1).inner_text().strip()},{cells.nth(2).inner_text().strip()}".replace("%", "")
    ok(got == want and want.split(",")[0] != want.split(",")[1], f"HW Verbal и HW Math — разные проценты ({got})")

    # 3. Частичные моки: рост и спад по предмету
    page.get_by_role("tab", name=re.compile("Partial Mock Tests")).click()
    chips = row.locator("[data-partial=verbal]")
    texts = [chips.nth(i).inner_text().replace("\n", " ") for i in range(chips.count())][-3:]
    ok("+60" in texts[1] and "−20" in texts[2], f"Verbal от мока к моку: {texts}")
    math = row.locator("[data-partial=math]").last.inner_text()
    ok("600" in math and "+" not in math, "Math сравнивается только с Math")
    page.screenshot(path=SHOTS + "/privacy-partial.png", full_page=True)

    # 4. Отметки занятия
    go(page, "Расписание")
    lid = sql("select id from lessons where topic = 'E2E-PR Math 2'")
    day = sql(f"select lesson_date from lessons where id = '{lid}'")
    page.goto(f"{BASE}/admin/lessons?lesson={lid}&date={day}")
    page.get_by_label("Тема занятия").fill("E2E-PR новая тема")
    page.get_by_role("group", name="Присутствие: Ахметов Тимур").get_by_role("button", name="не был").or_(page.get_by_role("group", name="Присутствие: Ахметов Тимур").get_by_role("button").nth(2)).first.click()
    expect(page.get_by_text("Есть несохранённые изменения")).to_be_visible()
    pressed = page.get_by_role("group", name="Присутствие: Ахметов Тимур").locator("[aria-pressed=true]").inner_text()
    go(page, "Тесты")
    page.wait_for_url(re.compile("/admin/tests"))
    go(page, "Расписание")
    expect(page.get_by_label("Тема занятия")).to_have_value("E2E-PR новая тема")
    ok(page.get_by_role("group", name="Присутствие: Ахметов Тимур").locator("[aria-pressed=true]").inner_text() == pressed, "несохранённые тема и отметки занятия на месте")
    page.get_by_role("button", name="Сохранить отметки").click()
    expect(page.get_by_text("Отметки сохранены", exact=False)).to_be_visible()
    ok(page.get_by_text("Есть несохранённые изменения").count() == 0 and sql(f"select topic from lessons where id = '{lid}'") == "E2E-PR новая тема", "после сохранения черновик убран")
    page.get_by_role("button", name="Выйти").click()
    page.wait_for_url(BASE + "/")
    ok(page.evaluate("Object.keys(sessionStorage).filter(k => k.startsWith('sp-draft:')).length") == 0, "при выходе черновики стираются")

    # 5. Куратор: отчёт об office hours
    login(page, "dana.erlanova", "Dana-New-2026")
    go(page, "Office hours")
    wait = page.get_by_role("region", name="Ждут отчёта")
    li = wait.locator("li", has_text="E2E-PR вопросы")
    expect(li).to_be_visible()
    page.screenshot(path=SHOTS + "/oh-waiting.png", full_page=True)
    li.get_by_role("button", name="Написать отчёт").click()
    form = page.get_by_role("region", name="Отчёт", exact=True)
    ok(form.get_by_label("Длительность, минут").input_value() == "90", "дата и длительность подставлены из расписания")
    form.get_by_label("Тема — что проходили").fill("E2E-PR Transitions")
    form.get_by_label("Общая обратная связь").fill("Пришли трое, путают however и therefore")
    form.get_by_role("button", name="Ахметов Тимур").click()
    page.screenshot(path=SHOTS + "/oh-form.png", full_page=True)
    form.get_by_role("button", name="Сохранить отчёт").click()
    expect(page.get_by_text("Отчёт сохранён", exact=False)).to_be_visible()
    table = page.get_by_role("region", name="Отчёты")
    expect(table.get_by_text("E2E-PR Transitions")).to_be_visible()
    expect(table.get_by_text("1 ч 30 мин").first).to_be_visible()
    ok(wait.locator("li", has_text="E2E-PR вопросы").count() == 0, "отчёт в таблице, из «Ждут отчёта» занятие ушло")
    page.get_by_role("button", name="+ Отчёт").click()
    form.get_by_label("Группа").select_option(label="SAT-3B")
    form.get_by_label("Тема — что проходили").fill("E2E-PR без расписания")
    form.get_by_label("Длительность, минут").fill("45")
    form.get_by_role("button", name="Сохранить отчёт").click()
    expect(table.get_by_text("E2E-PR без расписания")).to_be_visible()
    ok(sql("select count(*) from sat_session_reports where topic like 'E2E-PR%'") == "2", "отчёт можно написать и без занятия в расписании")
    page.screenshot(path=SHOTS + "/oh-list.png", full_page=True)
    ok(not errors, f"нет ошибок JS: {errors}")
    phone = browser.new_context(viewport={"width": 390, "height": 844}, locale="ru-RU", is_mobile=True).new_page()
    login(phone, "dana.erlanova", "Dana-New-2026")
    phone.goto(BASE + "/admin/office-hours")
    expect(phone.get_by_role("region", name="Отчёты")).to_be_visible()
    ok(phone.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "на телефоне страница не шире экрана")
    browser.close()

sql(CLEAN)
sql(f"update enrollments set starts_on = '{START}' where {EN}")
print(f"\nE2E черновики, HW, partial, office hours: {len(results)} проверок пройдено")
