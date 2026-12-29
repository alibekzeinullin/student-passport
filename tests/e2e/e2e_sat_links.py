"""E2E: кружки и баллы у ученика — ссылки, страница посещаемости, телефон без обрезки, клетка Attendance & HW → занятие (24 дек 2026). После e2e_sat1–12."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
BASE = "http://localhost:3000"
results: list[str] = []
E2E_SHOTS = os.environ.get("E2E_DIR", ".") + "/shots"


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


def sat_tab(page):
    """Тимур учится и в менторстве, и на SAT."""
    page.get_by_role("tab", name="SAT", exact=True).or_(page.get_by_role("button", name="SAT", exact=True)).first.click()


T = "(select id from students where first_name='Тимур')"
GR = f"(select group_id from enrollments where student_id={T} and course_id='sat' and ends_on is null)"
CLEAN = "delete from lessons where topic like 'E2E-LINK%';"
EN = f"student_id={T} and course_id='sat' and ends_on is null"
START = sql(f"select starts_on from enrollments where {EN}")
sql(CLEAN)
sql(f"update enrollments set starts_on = current_date - 30 where {EN}")
for ago, title, att, late in ((4, "Verbal", "late", "12"), (4, "Math", "absent", "null")):
    sql(f"""insert into lessons (group_id, lesson_date, starts_at, title, topic) values ({GR}, current_date - {ago}, '{'07:10' if title == 'Verbal' else '08:10'}', '{title}', 'E2E-LINK {title} — очень длинная тема занятия для проверки телефона');
    insert into lesson_marks (lesson_id, student_id, attendance, late_min) select id, {T}, '{att}', {late} from lessons where topic like 'E2E-LINK {title}%';""")

sql(f"insert into lessons (group_id, lesson_date, starts_at, title, topic, homework) values ({GR}, current_date, '00:05', 'Verbal', 'E2E-LINK HW', 'по 1 примеру на каждый вид clause: independent, dependent, relative, noun clause. Подчеркнуть подлежащее и сказуемое в каждом примере')")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    errors: list[str] = []
    ctx = browser.new_context(viewport={"width": 1400, "height": 1000}, locale="ru-RU")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    for name, path in (("Домашки", "homework"), ("Practice Tests", "tests"), ("Achievements", "achievements"), ("Посещаемость", "attendance")):
        page.goto(BASE + "/dashboard")
        sat_tab(page)
        page.locator(f"main a[href='/dashboard/{path}']", has_text=name).first.click()
        page.wait_for_url(f"{BASE}/dashboard/{path}")
    ok(True, "четыре кружка ведут на свои страницы")
    expect(page.get_by_text("опоздали на 12 мин")).to_be_visible()
    page.get_by_role("button", name=re.compile("Пропуски")).click()
    expect(page.get_by_text("E2E-LINK Math", exact=False)).to_be_visible()
    ok(page.get_by_text("E2E-LINK Verbal", exact=False).count() == 0, "посещаемость: минуты опоздания, фильтр пропусков")
    ctx.storage_state(path="/tmp/st.json")

    phone = browser.new_context(viewport={"width": 390, "height": 844}, locale="ru-RU", storage_state="/tmp/st.json", is_mobile=True, has_touch=True, device_scale_factor=2)
    m = phone.new_page()
    m.goto(BASE + "/dashboard")
    sat_tab(m)
    fb = m.get_by_role("region", name="Сильные стороны и точки роста")
    expect(fb).to_be_visible()
    m.wait_for_timeout(1200)
    ok(m.get_by_text("От учителей", exact=True).count() == 0, "подписи «От учителей» нет")
    wide = m.evaluate("[...document.querySelectorAll('main section')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length")
    ok(wide == 0 and m.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "на телефоне ничего не шире экрана")
    m.screenshot(path=E2E_SHOTS + "/links-phone.png", full_page=True)
    # подписи графиков не налезают друг на друга и не шире своей карточки
    sql(f"""delete from mocks where title like 'E2E-PH%';
      insert into mocks(stream_id, title, kind, mock_date) select g.stream_id, 'E2E-PH ' || i || ' · BB ' || (12 - i), 'full', current_date - (90 - i * 10)
        from groups g, generate_series(1, 5) i where g.id = (select e.group_id from enrollments e join groups gg on gg.id = e.group_id where e.student_id = {T} and gg.course_id = 'sat' and e.ends_on is null limit 1);
      insert into mock_results(mock_id, student_id, verbal, math) select id, {T}, 600, 650 from mocks where title like 'E2E-PH%'""")
    m.reload()
    sat_tab(m)
    m.get_by_role("button", name=re.compile("Вся статистика")).click()
    path = m.get_by_role("region", name="Путь к цели")
    expect(path.get_by_text("BB 11")).to_be_visible()
    m.wait_for_timeout(800)
    over = path.evaluate("""el => { const b = [...el.querySelectorAll('p')].filter(e => !e.children.length && e.textContent.trim()).map(e => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(), p = e.getBoundingClientRect(); // обрезанное многоточием не считаем
        return { left: Math.max(t.left, p.left), right: Math.min(t.right, p.right), top: t.top, bottom: t.bottom } });
      let n = 0; for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (Math.min(b[i].right, b[j].right) - Math.max(b[i].left, b[j].left) > 2 && Math.min(b[i].bottom, b[j].bottom) - Math.max(b[i].top, b[j].top) > 5) n++; return n }""")
    ok(over == 0, "телефон: подписи «Пути к цели» не налезают друг на друга")
    chips = m.evaluate("[...document.querySelectorAll('#sat-stats section')].filter(s => [...s.querySelectorAll('li, button')].some(e => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1)).length")
    ok(chips == 0, "телефон: темы и проценты не выходят за карточку")
    sql("delete from mocks where title like 'E2E-PH%'")
    m.goto(BASE + "/dashboard/attendance")
    expect(m.get_by_text("опоздали на 12 мин")).to_be_visible()
    m.screenshot(path=E2E_SHOTS + "/links-phone-att.png")

    ctx2 = browser.new_context(viewport={"width": 1400, "height": 1000}, locale="ru-RU")
    a = ctx2.new_page()
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "alibek", "Admin-1234")
    a.wait_for_url(re.compile("/admin"))
    gid = sql(f"select {GR}")
    ids = {t: sql(f"select id from lessons where topic like 'E2E-LINK {t}%'") for t in ("Verbal", "Math")}
    a.goto(f"{BASE}/admin/results?group={gid}&view=attendance")
    row = a.locator("tbody tr", has_text="Тимур").first
    cell = row.locator("td span", has=a.locator(f"a[href*='{ids['Verbal']}']")).first
    expect(cell).to_be_visible()
    a.screenshot(path=E2E_SHOTS + "/links-grid.png")
    for title, pos in (("Verbal", {"x": 6, "y": 5}), ("Math", {"x": 28, "y": 17})):
        a.goto(f"{BASE}/admin/results?group={gid}&view=attendance")
        expect(cell).to_be_visible()
        b = cell.bounding_box()
        a.mouse.click(b["x"] + pos["x"], b["y"] + pos["y"])
        a.wait_for_url(re.compile(f"lesson={ids[title]}"))
        expect(a.get_by_role("heading", name=re.compile(f"· {title}$"))).to_be_in_viewport()
    ok(True, "половины клетки открывают свои занятия: слева Verbal, справа Math")
    a.wait_for_timeout(1500)
    expect(a.get_by_role("heading", name=re.compile("· Math$"))).to_be_in_viewport()
    a.screenshot(path=E2E_SHOTS + "/links-lesson.png")
    a.get_by_role("link", name=re.compile("Вернуться к таблице")).click()
    expect(a.get_by_role("tab", name="Attendance & HW")).to_have_attribute("aria-selected", "true")
    ok(True, "назад — в ту же таблицу")
    ok(not errors, f"нет ошибок JS: {errors}")
    browser.close()

sql(CLEAN)
sql(f"update enrollments set starts_on = '{START}' where {EN}")
print(f"\nE2E ссылки SAT: {sum(r.startswith('ok') for r in results)} проверок пройдено")
