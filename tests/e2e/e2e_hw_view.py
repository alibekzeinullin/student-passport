"""E2E: домашка у ученика — последняя по Verbal и по Math целиком, ссылки короткими кнопками,
старые обрезаны с «Показать полностью». После e2e_sat1–12."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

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


G = sql("select id from groups where name='SAT-3B'")
sql("update lessons set homework='', no_homework=false where lesson_date >= current_date - 30")
LONG = "по 1 примеру на каждый вид clause: independent, dependent, relative, noun clause. Подчеркнуть подлежащее и сказуемое в каждом. Принести в тетради."
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, homework) values ('{G}', current_date, '04:00', 60, 'Verbal', E'Google Classroom: https://classroom.google.com/c/OTAyNjYxMzMwNzkw?cjc=lhkmljse\\\\n{LONG}')")
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, homework) values ('{G}', current_date, '03:00', 60, 'Math', 'доделать задания в конце презентации (слайды 15 и 16), затем решить 10 задач из практиса по exponents and radicals и записать вопросы к следующему занятию')")
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, homework) values ('{G}', current_date, '02:00', 60, 'Verbal', 'старая домашка: прочитать статью и выписать 15 новых слов с переводом и примерами, затем составить с ними пять предложений по теме урока. Дополнительно повторить правила пунктуации, решить два упражнения из рабочей тетради и подготовить короткий пересказ статьи на одну минуту для следующего занятия')")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1100}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("timur")
    page.get_by_placeholder("Введите пароль").fill("Stud-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    card = page
    now = card.locator("li", has_text="К следующему занятию")
    expect(now).to_have_count(2)
    ok(True, "к следующему занятию — последняя домашка и по Verbal, и по Math")
    v = now.filter(has_text="Verbal")
    chip = v.get_by_role("link", name=re.compile("Google Classroom"))
    expect(chip).to_have_attribute("href", re.compile(r"^https://classroom\.google\.com/c/OTAyNjYxMzMwNzkw"))
    ok(v.get_by_text("classroom.google.com/c/").count() == 0, "длинный адрес не показывается — вместо него кнопка «Google Classroom ↗»")
    full = v.locator("p").filter(has_text="noun clause").first
    ok(full.evaluate("e => e.scrollHeight <= e.clientHeight + 1"), "текст Verbal виден целиком")
    m = now.filter(has_text="Math").locator("p").filter(has_text="слайды 15 и 16").first
    ok(m.evaluate("e => e.scrollHeight <= e.clientHeight + 1"), "текст Math виден целиком")
    old = card.locator("li", has_text="старая домашка")
    expect(old.get_by_role("button", name="Показать полностью")).to_be_visible()
    old.get_by_role("button", name="Показать полностью").click()
    expect(old.get_by_role("button", name="Свернуть")).to_be_visible()
    ok(True, "старая домашка обрезана, «Показать полностью» раскрывает")
    page.screenshot(path=E2E_DIR + "/shots/hw-view.png", full_page=True)
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E домашка у ученика: {len(results)} проверок пройдено")
