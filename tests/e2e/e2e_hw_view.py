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
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, homework) values ('{G}', current_date, '03:00', 60, 'Math', 'доделать задания&nbsp; в конце презентации (слайды 15 и 16), затем решить 10 задач из практиса по exponents and radicals и записать вопросы к следующему занятию')")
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
    card = page.get_by_role("region", name="Домашнее задание")
    rows = card.get_by_role("link", name=re.compile("Verbal|Math"))
    expect(rows).to_have_count(3)
    ok(card.get_by_text("к следующему занятию", exact=True).count() == 2, "на главной — короткие строки, «к следующему занятию» по Verbal и Math")
    v = rows.filter(has_text="Verbal").first
    m = rows.filter(has_text="Math").first
    cv = v.evaluate("e => getComputedStyle(e).borderLeftColor")
    cm = m.evaluate("e => getComputedStyle(e).borderLeftColor")
    ok(cv == "rgb(79, 107, 216)" and cm == "rgb(42, 157, 143)", f"разные цвета: Verbal синий, Math бирюзовый ({cv}, {cm})")
    ok(page.get_by_role("region", name="Ближайшие занятия").count() == 0, "«Ближайшие занятия» убраны — есть расписание")
    rows = card.locator("a[href='/dashboard/homework']")
    hs = [rows.nth(i).bounding_box()["height"] for i in range(rows.count())]
    ok(all(h < 70 for h in hs), f"на главной у домашки только название в одну строку ({[round(h) for h in hs]})")
    ok(card.get_by_text("Google Classroom", exact=False).count() == 0 and card.get_by_text("&nbsp;").count() == 0, "в названии нет ссылок и «&nbsp;»")
    fb = page.get_by_role("region", name="Сильные стороны и точки роста")
    bh = card.bounding_box()
    bf = fb.bounding_box()
    ok(abs(bh["height"] - bf["height"]) < 2 and abs(bh["width"] - bf["width"]) < 2 and abs(bh["y"] - bf["y"]) < 2, f"домашка и «от учителей» — одного размера в один ряд ({bh['width']:.0f}×{bh['height']:.0f} / {bf['width']:.0f}×{bf['height']:.0f})")
    ok(bh["width"] + bf["width"] > 1200, "две карточки на всю ширину")
    page.screenshot(path=E2E_DIR + "/shots/hw-card.png", full_page=False, clip={"x": 0, "y": max(0, card.bounding_box()["y"] - 20), "width": 1500, "height": 420})
    v.click()
    page.wait_for_url(BASE + "/dashboard/homework")
    ok(page.get_by_text("&nbsp;", exact=False).count() == 0, "на странице домашки нет «&nbsp;»")
    w = page.locator("div.sp-rise").first.bounding_box()["width"]
    ok(w > 1300, f"страница домашки той же ширины, что и кабинет ({w:.0f}px)")
    full = page.locator("li").filter(has_text="noun clause").first
    expect(full).to_be_visible()
    chip = full.get_by_role("link", name=re.compile("Google Classroom"))
    expect(chip).to_have_attribute("href", re.compile(r"^https://classroom\.google\.com/c/OTAyNjYxMzMwNzkw"))
    ok(full.get_by_text("classroom.google.com/c/").count() == 0, "на странице «Домашка» — всё целиком, ссылка кнопкой")
    ok(page.get_by_text("Принести в тетради.").count() == 1 and page.get_by_text(re.compile("подготовить короткий пересказ")).count() == 1, "старые домашки тоже целиком")
    page.screenshot(path=E2E_DIR + "/shots/hw-view.png", full_page=True)
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E домашка у ученика: {len(results)} проверок пройдено")
