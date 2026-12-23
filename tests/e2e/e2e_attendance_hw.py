"""E2E: вкладка «Attendance & HW» в «Результатах» (23 дек 2026). Своя группа ATT, после себя убирает. После e2e_sat1–2."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
BASE = "http://localhost:3000"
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


CLEAN = "delete from students where email like 'att-%@students.todayscholars.local'; delete from groups where name in ('ATT','ATT-OLD');"
sql(CLEAN)
G = "(select id from groups where name='{}')"
S = "(select id from students where email='att-{}@students.todayscholars.local')"
q = ["insert into groups (name, stream_id, course_id) select n, stream_id, 'sat' from groups, unnest(array['ATT','ATT-OLD']) n where name='SAT-3B';"]
for i, name in enumerate(["Первый", "Второй", "Третий"]):
    q.append(f"insert into students (first_name, last_name, email) values ('{name}', 'Аттест', 'att-{i}@students.todayscholars.local');")
    # третий пришёл 5 дней назад из ATT-OLD
    q.append(f"insert into enrollments (student_id, course_id, group_id, starts_on) values ({S.format(i)}, 'sat', {G.format('ATT')}, current_date - {5 if i == 2 else 40});")


def lesson(group: str, ago: int, title: str, time: str):
    q.append(f"insert into lessons (group_id, lesson_date, starts_at, title) values ({G.format(group)}, current_date - {ago}, '{time}', '{title}');")


def mark(group: str, ago: int, title: str, i: int, att: str, hw: str = "null", late: str = "null"):
    q.append(f"insert into lesson_marks (lesson_id, student_id, attendance, homework, late_min) select id, {S.format(i)}, '{att}', {hw}, {late} from lessons where group_id={G.format(group)} and lesson_date=current_date - {ago} and title='{title}';")


for ago in (10, 3):
    lesson("ATT", ago, "Verbal", "09:00")
    lesson("ATT", ago, "Math", "11:00")
lesson("ATT", 3, "Практис", "15:00")
lesson("ATT-OLD", 10, "Math", "11:00")
mark("ATT", 10, "Verbal", 0, "present"); mark("ATT", 10, "Math", 0, "present")
mark("ATT", 3, "Verbal", 0, "late", "'done'", "5"); mark("ATT", 3, "Math", 0, "absent"); mark("ATT", 3, "Практис", 0, "present")
mark("ATT", 10, "Verbal", 1, "present"); mark("ATT", 10, "Math", 1, "present")
mark("ATT", 3, "Verbal", 1, "present", "'none'")
mark("ATT-OLD", 10, "Math", 2, "late", "null", "20")
sql("\n".join(q))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1400, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/results")
    page.locator("select", has=page.locator("option", has_text="ATT-OLD")).first.select_option(label="ATT")
    page.get_by_role("tab", name="Attendance & HW").click()
    table = page.locator("table").first
    expect(table.get_by_text("Аттест Первый")).to_be_visible()
    ok(table.locator("tbody tr").count() == 9, "по три строки на ученика")
    row = lambda n: table.locator("tbody tr").nth(n)
    names = [t.strip() for t in table.locator("tbody td[rowspan]").all_inner_texts()]
    first, second, third = (names.index(f"Аттест {x}") * 3 for x in ("Первый", "Второй", "Третий"))
    ok(table.locator("thead").get_by_text("практ.").count() == 1, "практис — отдельной колонкой")
    a = row(first)
    ok(a.get_by_label(re.compile("Verbal: опоздал на 5 мин\nMath: не был")).inner_text().strip() == "5", "опоздал на 5 минут на Verbal, не был на Math")
    ok("80%" in a.inner_text(), "Attendance считает оба предмета и практис: 4 из 5")
    ok(row(first + 2).get_by_label(re.compile("не был на занятии, HW не сдал")).count() == 1, "не пришёл — HW красный")
    ok(row(second).get_by_label(re.compile("Verbal: был\nMath: не отмечено")).count() == 1 and row(second + 2).get_by_label(re.compile("HW не отмечено")).count() == 1, "не отмечено — пунктир")
    ok("0%" in row(second + 1).inner_text(), "несделанное HW — 0%")
    ok(row(third).get_by_label(re.compile("Math: опоздал на 20 мин")).count() == 1, "отметка прежней группы видна")
    ok(row(third + 1).get_by_label(re.compile("ещё не был в группе")).count() == 1, "до прихода в группу — не «не отмечено»")
    page.screenshot(path=os.environ.get("E2E_DIR", ".") + "/shots/attendance-hw.png", full_page=True)
    ok(not errors, f"без ошибок на странице {errors[:2]}")
    browser.close()

sql(CLEAN)
print(f"E2E Attendance & HW: {len(results)} проверок пройдено")
