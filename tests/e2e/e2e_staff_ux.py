"""E2E: понятнее для сотрудников (22 дек 2026).
Список тестов: предмет, кто загрузил, по каждой группе «сдали X/Y», фильтры. Таблица результатов: колонки HW / Attendance /
SAT (лучший официальный) / AIM и средние по ним. Группы: «Убрать из группы» у учителя. После e2e_sat1–6."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
BASE = "http://localhost:3000"
results: list[str] = []


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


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


GB = sql("select id from groups where name='SAT-3B'")
TIMUR = sql("select id from students where first_name='Тимур'")
T = sql("select id from online_tests where title like 'Пробный SAT%' limit 1")
size = int(sql(f"select count(*) from enrollments where group_id='{GB}' and ends_on is null"))
done = int(sql(f"select count(distinct a.student_id) from test_attempts a join test_assignments ta on ta.id=a.assignment_id where ta.test_id='{T}' and ta.group_id='{GB}' and a.finished_at is not null"))
# черновик без публикации и официальный SAT Тимура
sql("insert into online_tests (title, kind, created_by) select 'Черновик UX', 'practice', user_id from staff_members where full_name='Ерлан Сапаров'")
sql(f"delete from sat_official_results where student_id='{TIMUR}'")
sql(f"insert into sat_official_results (student_id, exam_date, verbal, math) values ('{TIMUR}', current_date - 30, 520, 510), ('{TIMUR}', current_date - 10, 600, 590)")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1400, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))

    # 1. Тесты: статус по группам виден в списке
    page.goto(BASE + "/admin/tests")
    row = page.locator("li", has_text="Пробный SAT")
    expect(row.get_by_text(f"SAT-3B {done}/{size}", exact=False)).to_be_visible()
    expect(row.get_by_text("загрузил(а):", exact=False)).to_be_visible()
    expect(row.get_by_text("Verbal", exact=True)).to_be_visible()
    expect(row.get_by_text("Math", exact=True)).to_be_visible()
    ok(True, f"у теста видно группу «SAT-3B {done}/{size}», предмет и автора")
    draft = page.locator("li", has_text="Черновик UX")
    expect(draft.get_by_text("не опубликован")).to_be_visible()
    expect(draft.get_by_text("Ерлан Сапаров", exact=False)).to_be_visible()
    page.get_by_role("button", name=re.compile("^Не опубликованы")).click()
    expect(page.locator("li", has_text="Черновик UX")).to_be_visible()
    ok(page.locator("li", has_text="Пробный SAT").count() == 0, "фильтр «Не опубликованы» прячет опубликованные")
    page.get_by_role("button", name=re.compile("^Все")).click()

    # 2. Результаты: HW / Attendance / SAT / AIM, средние
    page.goto(BASE + "/admin/results")
    table = page.locator("table").first
    for h in ["HW Verbal", "HW Math", "Attendance", "SAT", "AIM"]:
        expect(table.locator("th", has_text=re.compile(f"^{h}$"))).to_be_visible()
    ok(True, "заголовки HW, Attendance, SAT, AIM")
    trow = table.locator("tr", has_text="Ахметов Тимур")
    expect(trow.get_by_text("1190", exact=False).last).to_be_visible()
    ok("1190" in trow.inner_text(), "в колонке SAT — лучший официальный (1190)")
    foot = table.locator("tfoot tr")
    ok("%" in foot.inner_text() and "1190" in foot.inner_text(), "в строке «Среднее по группе» есть HW/Attendance и SAT")

    # 3. Группы: «Убрать из группы» закрывает назначение сегодняшним днём
    page.goto(BASE + "/admin/groups")
    page.get_by_role("button", name=re.compile("SAT-3B")).click()
    panel = page.get_by_text("Учителя и куратор", exact=True).locator("..")
    ok(panel.get_by_text("никого (снять)").count() == 0, "нет пункта «никого (снять)»")
    sql(f"insert into group_staff (group_id, user_id, role, starts_on, subject) select '{GB}', user_id, 'teacher', current_date - 1, 'math' from staff_members where full_name='Марат Сейтов'")
    page.reload()
    page.get_by_role("button", name=re.compile("SAT-3B")).click()
    panel = page.get_by_text("Учителя и куратор", exact=True).locator("..")
    panel.locator("li", has_text="Марат Сейтов").get_by_role("button", name="Убрать из группы").click()
    expect(page.get_by_text("Марат Сейтов убран(а) из группы", exact=False)).to_be_visible()
    ok(sql(f"select ends_on = current_date from group_staff gs join staff_members m using(user_id) where m.full_name='Марат Сейтов' and gs.group_id='{GB}'") == "t", "учитель убран: последний день — сегодня")

    ok(not errors, f"нет ошибок JS: {errors}")
    browser.close()

# убрать за собой, чтобы не влиять на другие тесты
sql(f"delete from group_staff where group_id='{GB}' and user_id=(select user_id from staff_members where full_name='Марат Сейтов')")
sql("delete from online_tests where title='Черновик UX'")
sql(f"delete from sat_official_results where student_id='{TIMUR}' and exam_date >= current_date - 30")

print(f"E2E понятнее для сотрудников: {len(results)} проверок пройдено")
