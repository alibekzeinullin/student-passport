"""E2E: телефон — таблицы «Результатов» с узким именем; старые практисы скрыты, награды за них остаются; карточки «Следующий мок» и «Следующий SAT»
одинаковые; «Главная» с уведомлениями и «Расписание» отдельно. После e2e_sat1–12."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
results: list[str] = []


def sql(q: str) -> str:
    r = subprocess.run(["su", "postgres", "-c", "psql -d e2e -tA -v ON_ERROR_STOP=1"], input=q, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr)
    return r.stdout.strip().splitlines()[0] if r.stdout.strip() else ""


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


def login(page, name: str, pw: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(name)
    page.get_by_placeholder("Введите пароль").fill(pw)
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile(r"/(admin|dashboard)"))


G = sql("select id from groups where name='SAT-3B'")
OLD = sql(f"select string_agg(quote_literal(id), ',') from practices where group_id='{G}' and title like 'Неделя%'")
sql("delete from lessons where title='E2E-PHR мок'")
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, kind) values ('{G}', current_date + 5, '08:00', 180, 'E2E-PHR мок', 'mock')")
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
        errors: list[str] = []
        phone = dict(viewport={"width": 390, "height": 844}, locale="ru-RU", is_mobile=True, has_touch=True, device_scale_factor=2)

        st = b.new_context(**phone).new_page()
        st.on("pageerror", lambda e: errors.append(str(e)))
        login(st, "timur", "Stud-1234")
        sat = lambda pg: (pg.goto(BASE + "/dashboard"), pg.get_by_role("tab", name="SAT").click(), pg.get_by_role("group", name="Следующий мок").wait_for())
        sat(st)
        expect(st.get_by_text("Что перерешать")).to_be_visible()
        st.wait_for_timeout(800)
        awards = lambda pg: pg.get_by_label(re.compile("^Achievements: ")).get_attribute("aria-label")
        before = awards(st)
        ok(st.get_by_role("button", name=re.compile("^Неделя 1")).count() == 1, "до скрытия старый практис виден")
        sql(f"update practices set hidden = true where id in ({OLD})")
        sat(st)
        expect(st.get_by_text("Что перерешать")).to_be_visible()
        st.wait_for_timeout(1500)
        ok(st.get_by_text(re.compile(r"^Неделя \d+ ·")).count() == 0, "скрытых практисов у ученика нет")
        ok(awards(st) == before, f"награды не пропали ({before})")
        size = lambda pg, n: pg.get_by_role("group", name=n).bounding_box()
        def same(pg, where):
            m, s = size(pg, "Следующий мок"), size(pg, "Следующий SAT")
            ok(abs(m["width"] - s["width"]) < 1 and abs(m["height"] - s["height"]) < 1, f"{where}: мок и SAT одного размера ({m['width']:.0f}×{m['height']:.0f})")
            for n in ("Следующий мок", "Следующий SAT"):
                expect(pg.get_by_role("group", name=n)).to_contain_text(re.compile(r"\d{4}, 08:00\s*(через|завтра)"))
        same(st, "телефон")
        st.screenshot(path=E2E_DIR + "/shots/next-phone.png")
        st.context.storage_state(path="/tmp/phr.json")
        d = b.new_context(viewport={"width": 1440, "height": 1000}, locale="ru-RU", storage_state="/tmp/phr.json").new_page()
        sat(d)
        d.wait_for_timeout(1000)
        same(d, "компьютер")
        d.screenshot(path=E2E_DIR + "/shots/next-desktop.png")

        t = b.new_context(**phone).new_page()
        t.on("pageerror", lambda e: errors.append(str(e)))
        login(t, "alibek", "Admin-1234")
        t.goto(f"{BASE}/admin/results?group={G}")
        name = t.locator("table").first.locator("tbody tr td").first
        expect(name).to_contain_text("Ахметов Тимур")
        t.wait_for_timeout(1200)
        w = name.bounding_box()["width"]
        ok(w <= 115, f"телефон: имя занимает {w:.0f} из 390 px")
        t.screenshot(path=E2E_DIR + "/shots/results-phone.png", full_page=True)
        t.get_by_role("tab", name=re.compile("Practi", re.I)).click()
        t.wait_for_timeout(800)
        ok(t.locator("thead").get_by_text(re.compile(r"^Неделя \d+ ·")).count() == 0, "и у учителя старых практисов нет")
        t.goto(f"{BASE}/admin/results?group={G}&view=attendance")
        t.get_by_text("HW", exact=False).first.wait_for()
        t.wait_for_timeout(1500)
        t.screenshot(path=E2E_DIR + "/shots/attendance-phone.png")

        a = b.new_context(viewport={"width": 1440, "height": 1000}, locale="ru-RU").new_page()
        a.on("pageerror", lambda e: errors.append(str(e)))
        login(a, "erlan.saparov", "Erlan-New-2026")
        a.wait_for_url(BASE + "/admin/home")
        expect(a.get_by_role("heading", name="Главная")).to_be_visible()
        nav = a.get_by_role("navigation", name="Разделы")
        ok(nav.get_by_role("link").nth(0).inner_text() == "Главная" and nav.get_by_role("link").nth(1).inner_text() == "Расписание", "в шапке «Главная», за ней «Расписание»")
        a.wait_for_timeout(2000)
        a.screenshot(path=E2E_DIR + "/shots/sat-home.png", full_page=True)
        nav.get_by_role("link", name="Расписание").click()
        expect(a.get_by_role("heading", name="Эта неделя")).to_be_visible()
        a.wait_for_timeout(1200)
        ok(a.get_by_role("region", name=re.compile("Требует внимания|Мои задачи|Доп. занятия")).count() == 0, "в расписании — только расписание")
        a.screenshot(path=E2E_DIR + "/shots/sat-schedule.png", full_page=True)
        ok(not errors, f"без ошибок на страницах {errors[:2]}")
        b.close()
finally:
    sql("update practices set hidden = false")
    sql("delete from lessons where title='E2E-PHR мок'")
print(f"E2E телефон и главная: {len(results)} проверок пройдено")
