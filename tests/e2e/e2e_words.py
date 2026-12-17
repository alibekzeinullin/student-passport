"""E2E: оценка «Слова» (1–3 «жизни») на занятиях Verbal. После e2e_sat1–12.
Колонка есть только на Verbal; сохраняется; у ученика — кольцо «Слова», у группы — среднее."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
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


def login(page: Page, login: str, password: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(login)
    page.get_by_placeholder("Введите пароль").fill(password)
    page.get_by_role("button", name="Войти").click()


G = sql("select id from groups where name='SAT-3B'")
LV = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G}', current_date, '06:00', 60, 'Verbal') returning id")
# раньше Verbal — Math «без ДЗ»: на Verbal это не должно давать «ДЗ не задавали» (смотрим прошлый Verbal)
L0 = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, no_homework) values ('{G}', current_date, '05:50', 5, 'Math', true) returning id")
LM = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G}', current_date, '06:30', 60, 'Math') returning id")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1600, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # Verbal ведёт Дана (учитель Verbal в SAT-3B)
    login(page, "dana.erlanova", "Dana-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    page.get_by_role("button", name=re.compile(r"06:00.*SAT-3B")).first.click()
    expect(page.get_by_role("columnheader", name="Слова")).to_be_visible()
    ok(page.get_by_text("ДЗ не задавали").count() == 0 and page.get_by_role("group", name=re.compile("^ДЗ: ")).count() > 0, "«без ДЗ» на Math не мешает отметить ДЗ на Verbal")
    page.get_by_role("group", name="Слова: Нурланов Дамир").get_by_role("button", name="♡ 0").click()
    page.get_by_role("group", name="Слова: Ахметов Тимур").get_by_role("button", name="♥♥ 2").click()
    page.get_by_role("group", name="Слова: Сатова Дария").get_by_role("button", name="♥♥♥ 3").click()
    page.get_by_role("button", name="Всем без отметки — «был»").click()
    page.get_by_role("button", name="Сохранить отметки").click()
    expect(page.get_by_text("Отметки сохранены", exact=False)).to_be_visible()
    got = sql(f"select string_agg(s.first_name || '=' || m.words, ',' order by s.first_name) from lesson_marks m join students s on s.id=m.student_id where m.lesson_id='{LV}' and m.words is not null")
    ok(got == "Дамир=0,Дария=3,Тимур=2", f"оценки за слова сохранены, в том числе 0 — сердца сгорели ({got})")
    page.screenshot(path=E2E_DIR + "/shots/words-lesson.png", full_page=True)
    page.get_by_role("button", name="Закрыть").click()


    page.goto(BASE + "/admin/groups")
    page.get_by_role("button", name=re.compile("^SAT-3B")).first.click()
    expect(page.locator("tr", has_text="Ахметов Тимур").get_by_text("♥ 2.0")).to_be_visible()
    ok(True, "в группе — среднее по словам")
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")

    # Math ведёт Ерлан — там колонки «Слова» нет
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    page.get_by_role("button", name=re.compile(r"06:30.*SAT-3B")).first.click()
    expect(page.get_by_role("columnheader", name="Активность")).to_be_visible()
    ok(page.get_by_role("columnheader", name="Слова").count() == 0, "на Math колонки «Слова» нет")
    page.get_by_role("button", name="Закрыть").click()
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")

    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    expect(page.get_by_label(re.compile("^Посещаемость:"))).to_be_visible()
    expect(page.get_by_label(re.compile("^Практисы, первая попытка:"))).to_be_visible()
    ok(page.get_by_label(re.compile("^Слова:")).count() == 0, "у ученика кольца «Слова» нет — посещаемость, домашки, практисы, награды")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E слова: {len(results)} проверок пройдено")
