"""E2E: ученик, ушедший со всех курсов (все зачисления закрыты), не появляется в менторстве.
Запуск — после e2e_sat1 (нужна SAT-ученица «Сатова» и ученик менторство+SAT «Ахметов»). См. README.md рядом."""
import os
import subprocess
from playwright.sync_api import sync_playwright, expect

E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"


def sql(q: str) -> str:
    return subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()


def ok(cond: bool, msg: str):
    print(("ok   " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        raise SystemExit(1)


# Сатова уходит с SAT: зачисление закрыто, других нет
sql("update enrollments set ends_on=current_date, end_reason='left' where ends_on is null and student_id in (select id from students where last_name='Сатова')")
ok(sql("select count(*) from enrollments e join students s on s.id=e.student_id where s.last_name='Сатова' and e.ends_on is null") == "0", "у Сатовой нет активных зачислений")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ru-RU").new_page()
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(BASE + "/admin")
    expect(page.get_by_text("Айлин", exact=False).first).to_be_visible()
    page.wait_for_timeout(800)
    ok(page.get_by_text("Сатова").count() == 0, "ушедшая со всех курсов не в менторском реестре")
    ok(page.get_by_text("Ахметов").count() > 0, "ученик менторства остаётся")
    page.goto(BASE + "/admin/attendance")
    expect(page.get_by_text("Дуйсенова", exact=False).first).to_be_visible()
    page.wait_for_timeout(800)
    ok(page.get_by_text("Сатова", exact=False).count() == 0, "ушедшей нет в менторской посещаемости")
    browser.close()
