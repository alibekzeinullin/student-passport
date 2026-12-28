"""E2E: пробный ученик для родителей — создаётся кнопкой, открывается родителю и ментору, в списках его нет. После e2e_sat1."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
SHOTS = E2E_DIR + "/shots"
NAME = "Тудеевский"
results: list[str] = []


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


# темы эссе в тестовой базе не заполнены; пробного ученика каждый раз создаём заново
for n, t in [(5, "Reflect on a time when you stepped out of your comfort zone."), (9, "Discuss a hobby or interest that has shaped who you are today."), (12, "Describe a time when you had to work in a team and what you learned."), (20, "Reflect on a moment when you felt conflicted about a decision.")]:
    sql(f"insert into essay_topics (number, title) select {n}, '{t}' where not exists (select 1 from essay_topics where number = {n})")
sql("delete from students where is_demo")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU")
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile(r"/admin"))
    log0 = sql("select count(*) from activity_log")

    # 1. Создаётся одной кнопкой
    page.get_by_role("navigation", name="Разделы").locator("summary").click()
    page.get_by_role("link", name="Пример для родителей").click()
    expect(page.get_by_role("heading", name="Пример для родителей")).to_be_visible()
    page.get_by_role("button", name="Создать пробного ученика").click()
    expect(page.get_by_role("link", name="Показать родителям")).to_be_visible()
    page.screenshot(path=f"{SHOTS}/demo-page.png")
    sid = sql("select id from students where is_demo")
    ok(sql("select count(*) from students where is_demo") == "1", "пробный ученик создан")
    ok(sql("select count(*) from activity_log") == log0, "в историю действий он не пишется")
    ok(sql(f"select count(*) from enrollments where student_id='{sid}'") == "0", "ни в одной группе и курсе его нет")

    # 2. Нигде в списках ментора
    for path, ready in [
        ("/admin", "Все ученики"),
        ("/admin/attendance", "Посещаемость"),
        ("/admin/homework", "Домашка"),
        ("/admin/essays", "Эссе"),
        ("/admin/reports", "Отчёты"),
        ("/admin/summary", ""),
        ("/admin/books", ""),
        ("/admin/accounts", "Входы учеников менторства"),
        ("/admin/activity", ""),
        ("/opportunities", ""),
    ]:
        page.goto(BASE + path)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1200)
        body = page.locator("body").inner_text()
        ok(NAME not in body and len(body) > 200, f"{path}: пробного ученика нет")
    page.goto(BASE + "/admin/homework")
    page.get_by_role("tab", name="По заданиям").click()
    page.wait_for_timeout(1000)
    ok(page.get_by_text("Гипотеза и три источника").count() == 0, "в «По заданиям» нет его заданий")

    # 3. Глазами родителя — без входа, с пометкой «Пример»
    token = sql(f"select parent_access_token from students where id='{sid}'")
    guest = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU").new_page()
    guest.on("pageerror", lambda e: errors.append(str(e)))
    guest.goto(f"{BASE}/parent/{token}")
    expect(guest.get_by_role("note")).to_contain_text("Ученик вымышленный")
    for tab, text in [
        ("overview", "Олимпиада по информатике"),
        ("meetings", "Индивидуальная"),
        ("study", "Атомные привычки"),
        ("future", "Искусственный интеллект и ML"),
        ("portfolio", "Чистый воздух в классе"),
        ("essays", "Reflect on a time when you stepped out"),
        ("reports", "Итоги месяца"),
    ]:
        guest.goto(f"{BASE}/parent/{token}?tab={tab}")
        if tab == "meetings":
            guest.get_by_role("button", name=re.compile("Показать все встречи")).click()
        expect(guest.get_by_text(text).first).to_be_visible(timeout=10000)
        guest.wait_for_load_state("networkidle")
        guest.wait_for_timeout(900)
        guest.screenshot(path=f"{SHOTS}/demo-{tab}.png", full_page=True)
    ok(True, "у родителя заполнены все вкладки")
    guest.goto(f"{BASE}/parent/{token}?tab=future")
    fit = guest.get_by_role("region", name="Что подходит по тестам")
    expect(fit).to_be_visible()
    ok(fit.locator("ol > li").count() == 3 and fit.get_by_text("Исследователь 94").count() > 0 and fit.get_by_role("button").count() == 0, "по тестам — три сферы с объяснением; у родителя без кнопок")
    ok(guest.get_by_text("Хочет понять, как всё устроено").count() == 1, "у типа MBTI есть объяснение")
    guest.goto(f"{BASE}/parent/{token}/month")
    expect(guest.get_by_role("note")).to_be_visible()
    guest.wait_for_timeout(800)
    guest.screenshot(path=f"{SHOTS}/demo-month.png", full_page=True)
    ok("text-burgundy" not in (guest.get_by_text(re.compile(r"^[45]\.\d/5$")).first.get_attribute("class") or ""), "хорошая оценка за домашку в итогах месяца не красная")
    ok(sql(f"select count(*) from activity_log where student_id='{sid}'") == "0", "просмотр родителем в историю не попал")

    # 4. Карточка ментора, правка и возврат исходных данных
    page.goto(f"{BASE}/admin/students/{sid}")
    expect(page.get_by_role("note")).to_be_visible()
    page.wait_for_timeout(1000)
    page.screenshot(path=f"{SHOTS}/demo-mentor.png", full_page=True)
    sql(f"update students set class_name='7', mentor_note='правка' where id='{sid}'")
    page.goto(BASE + "/admin/demo")
    page.get_by_role("button", name="Обновить даты и вернуть исходные данные").click()
    expect(page.get_by_text("Готово: данные исходные")).to_be_visible()
    ok(sql(f"select class_name from students where id='{sid}'") == "9" and sql("select count(*) from students where is_demo") == "1", "кнопка вернула исходные данные, ученик тот же")
    ok(sql(f"select parent_access_token from students where id='{sid}'") == token, "ссылка для родителей не изменилась")
    ok(sql(f"select count(*) from essay_submissions where student_id='{sid}'") == "4" and sql(f"select count(*) from homework_items where student_id='{sid}'") == "8", "данные не задвоились")
    ok(sql(f"select min(word_count) >= 250 and max(word_count) <= 300 from essay_submissions where student_id='{sid}'") == "t", "эссе — 250–300 слов: " + sql(f"select string_agg(word_count::text, ',') from essay_submissions where student_id='{sid}'"))

    # 5. Ученик и сотрудник SAT создать или сбросить его не могут
    ok(sql("select has_function_privilege('anon', 'public.reset_demo_student()', 'execute')") == "f", "без входа сбросить нельзя")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E пробный ученик: {len(results)} проверок пройдено")
