"""E2E: SAT этап 3 — моки, практисы, таблица группы, комментарии, кабинет ученика. После e2e_sat1.py и e2e_sat2.py."""
import os
import re
import subprocess
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright, expect, Page

E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
SHOTS = E2E_DIR + "/shots"
results: list[str] = []
TODAY = datetime.now(ZoneInfo("Asia/Almaty")).date()


def sql(q: str) -> str:
    return subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()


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


def logout(page: Page):
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def create_mock(page: Page, title: str, date):
    page.get_by_role("button", name="+ Мок").click()
    page.locator("#nm-title").fill(title)
    page.locator("#nm-date").fill(date.isoformat())
    page.get_by_role("button", name="Создать").click()
    expect(page.get_by_text(f"{title} добавлен")).to_be_visible()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    login(page, "alibek", "Admin-1234")
    page.wait_for_url(BASE + "/admin")
    page.goto(BASE + "/admin/results")
    expect(page.get_by_role("heading", name="Результаты")).to_be_visible()

    # 1. Моки: ручной ввод и вставка из таблицы
    page.get_by_role("tab", name="Внести").click()
    page.locator("#mock-stream").select_option(label="Поток 3")
    create_mock(page, "Mock 1", TODAY - timedelta(days=21))
    create_mock(page, "Mock 2", TODAY)
    page.get_by_role("button", name=re.compile("^Mock 1")).click()
    page.get_by_label("Verbal: Ахметов Тимур").fill("520")
    page.get_by_label("Math: Ахметов Тимур").fill("540")
    page.get_by_role("button", name="Вставить из таблицы").click()
    page.get_by_label("Вставка из таблицы").fill("Дария Сатова\t500\t510\nНеизвестный Ученик\t400\t400")
    expect(page.get_by_text("Найдено 1 из 2", exact=False)).to_be_visible()
    page.get_by_role("button", name="Подставить в таблицу").click()
    ok(page.get_by_label("Verbal: Сатова Дария").input_value() == "500", "вставка из таблицы нашла ученика (имя в другом порядке)")
    page.get_by_role("button", name="Сохранить", exact=True).click()
    expect(page.get_by_text("Mock 1: баллы сохранены")).to_be_visible()
    ok(sql("select string_agg(total::text, ',' order by total) from mock_results") == "1010,1060", "итоги Mock 1: 1060 и 1010")
    page.get_by_role("button", name=re.compile("^Mock 2")).click()
    page.get_by_label("Verbal: Ахметов Тимур").fill("590")
    page.get_by_label("Math: Ахметов Тимур").fill("600")
    page.get_by_label("Verbal: Сатова Дария").fill("480")
    page.get_by_label("Math: Сатова Дария").fill("900")
    expect(page.get_by_text("Проверьте числа", exact=False)).to_be_visible()
    ok(page.get_by_role("button", name="Сохранить", exact=True).is_disabled(), "балл 900 не даёт сохранить")
    page.get_by_label("Math: Сатова Дария").fill("500")
    page.get_by_role("button", name="Сохранить", exact=True).click()
    expect(page.get_by_text("Mock 2: баллы сохранены")).to_be_visible()
    page.screenshot(path=f"{SHOTS}/21-mocks.png", full_page=True)

    # 2. Практисы приходят сами (из тестов на сайте) — здесь кладём их в базу напрямую, ручного ввода больше нет
    ok(page.get_by_role("tab", name="Практисы").count() == 0, "вкладки ручного ввода практисов нет")
    sql("""insert into practices (group_id, practice_date, topic_id, title, max_score)
           select g.id, current_date - 1, t.id, 'Percentages', 15 from groups g, sat_topics t where g.name='SAT-3B' and t.name='Percentages'""")
    sql("""insert into practice_results (practice_id, student_id, attempt, correct)
           select p.id, s.id, x.a, x.c from practices p, students s,
             (values ('Тимур', 1, 6), ('Тимур', 2, 11), ('Дария', 1, 13)) x(n, a, c)
           where s.first_name = x.n""")
    ok(sql("select count(*) from practice_results") == "3", "практис: 2 результата + перерешивание")
    page.reload()

    # 3. Таблица группы и комментарии
    page.get_by_role("tab", name="Смотреть").click()
    page.locator("#res-group").get_by_role("button", name=re.compile("^SAT-3B")).click()
    timur = page.locator("tr", has_text="Ахметов Тимур")
    expect(timur.get_by_text("1190")).to_be_visible()
    avg = page.locator("tfoot tr", has_text="Среднее по группе")
    expect(avg).to_be_visible()
    expect(avg.get_by_text("1035", exact=True)).to_be_visible()
    ok(page.get_by_role("columnheader", name="Ср. мок").count() == 0, "средних по ученику нет — внизу среднее группы по каждому моку и практису")
    ok(timur.get_by_text("40%").count() == 0, "во вкладке Mock Tests практисов нет")
    page.get_by_role("tab", name=re.compile("Practice Tests")).click()
    expect(timur.get_by_text("40%")).to_be_visible()
    ok(timur.get_by_text("→ 73%").count() == 0 and timur.get_by_text("1190").count() == 0, "практисы — своей вкладкой, только первая попытка (без перерешивания), моков там нет")
    page.get_by_role("tab", name=re.compile("Mock Tests")).first.click()
    ok(page.get_by_text("Путь к цели").count() == 0 and page.get_by_role("button", name="подробнее").count() == 0, "лишних колонок «путь к цели» и «подробнее» нет")
    timur.get_by_role("button", name="Ахметов Тимур").click()
    expect(page.get_by_text("Слабые темы — что подтянуть")).to_be_visible()
    ok(page.get_by_text("Percentages (73%)").count() == 1, "слабое место в полной информации — лучшая попытка 11/15 = 73%")
    page.get_by_role("button", name="изменить", exact=True).click()
    page.locator("#bi-school").fill("НИШ ФМН")
    page.locator("#bi-birth").fill("2010-05-14")
    page.locator("#bi-note").fill("По средам олимпиадный кружок")
    page.get_by_role("button", name="Сохранить", exact=True).click()
    expect(page.get_by_text("Важно: По средам олимпиадный кружок")).to_be_visible()
    ok(sql("select school||'|'||birth_date from students where first_name='Тимур'") == "НИШ ФМН|2010-05-14", "базовая информация ученика сохраняется")
    page.get_by_role("button", name="+ Вступительный экзамен").click()
    page.locator("#en-result").fill("17/20")
    page.locator("#en-result").locator("xpath=../..").get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("Вступительный экзамен сохранён")).to_be_visible()
    expect(page.get_by_text("17/20", exact=True)).to_be_visible()
    ok(sql("select entrance_result from students where first_name='Тимур'") == "17/20", "вступительный в свободном формате (17/20)")
    daria = page.locator("tr", has_text="Сатова Дария")
    ok(daria.locator('[data-status="risk"]').count() == 1, "у Дарии риск (балл упал между моками) — имя красным")
    page.get_by_label("Комментарий", exact=True).fill("Нужен разговор с родителем о нагрузке")
    page.get_by_role("button", name="Добавить", exact=True).click()
    expect(page.get_by_text("Комментарий добавлен")).to_be_visible()
    page.get_by_label("Комментарий", exact=True).fill("Хороший рост по Math. На этой неделе — тайминг в Verbal.")
    page.get_by_label("увидят ученик и родитель").check()
    page.get_by_role("button", name="Добавить", exact=True).click()
    expect(page.get_by_text("Только для команды")).to_be_visible()
    expect(page.get_by_text("Увидят ученик и родитель · ", exact=False)).to_be_visible()
    page.screenshot(path=f"{SHOTS}/23-overview.png", full_page=True)
    logout(page)

    # 4. Ученик видит свои результаты и только «семейный» комментарий
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    expect(page.get_by_text("Мои результаты", exact=True)).to_be_visible()
    # у Тимура лучший = последний (Mock 2) → одна широкая карточка с обеими подписями
    both = page.get_by_label("Лучший и последний результат", exact=True)
    expect(both).to_contain_text("Mock 2")
    expect(both.get_by_text("Verbal")).to_be_visible()
    expect(both.get_by_text("Math")).to_be_visible()
    expect(both.get_by_text(re.compile(r"с начала$"))).to_be_visible()
    expect(both.get_by_text(re.compile(r"к прошлому$"))).to_be_visible()
    ok(page.get_by_label("Лучший результат", exact=True).count() == 0 and page.get_by_text("из 1600", exact=True).count() == 1,
       "лучший и последний совпали — одна карточка вместо двух, обе подписи на месте")
    expect(page.get_by_text(re.compile(r"осталось 310$"))).to_be_visible()
    expect(page.get_by_text("Verbal", exact=True).first).to_be_visible()
    expect(page.get_by_text("Динамика: моки и официальный SAT", exact=True)).to_be_visible()
    ok(page.get_by_role("button", name="Показать", exact=True).count() == 0, "динамика открыта по умолчанию")
    page.get_by_role("button", name="Вся статистика ▼").click()
    expect(page.get_by_role("heading", name="Вся статистика")).to_be_visible()
    expect(page.get_by_text(re.compile(r"^\d+ из \d+$")).first).to_be_visible()
    ok(True, "по нажатию на цель — вся статистика и место по каждому моку")
    ok(page.get_by_text("Хороший рост по Math", exact=False).count() == 0, "комментарии по занятиям на главной не показываются")
    page.get_by_role("link", name=re.compile(r"Все комментарии \(1\)")).click()
    page.wait_for_url(BASE + "/dashboard/comments")
    expect(page.get_by_text("Хороший рост по Math", exact=False)).to_be_visible()
    ok(page.get_by_text("Нужен разговор с родителем", exact=False).count() == 0, "командный комментарий ученику не виден")
    page.goto(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    expect(page.get_by_text("повторить в течение 2 недель", exact=False).first).to_be_visible()
    # тема раскрывается: история с перерешиванием
    page.locator("li").filter(has=page.get_by_text("повторить в течение 2 недель", exact=False)).first.get_by_role("button").first.click()
    ok(page.get_by_text("попыток: 2").count() >= 1, "в истории темы видно перерешивание")
    page.wait_for_timeout(500)
    page.screenshot(path=f"{SHOTS}/24-student-results.png", full_page=True)
    logout(page)

    # 5. Учитель: вносит в своей группе, моки не создаёт
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(BASE + "/admin/lessons")
    page.get_by_role("link", name="Результаты").click()
    page.get_by_role("tab", name="Внести").click()
    ok(page.get_by_role("button", name="+ Мок").count() == 0, "учитель не создаёт моки")
    page.get_by_role("button", name=re.compile("^Mock 2")).click()
    ok(page.get_by_label("Verbal: Ахметов Тимур").is_enabled(), "учитель вносит баллы ученикам своей группы")
    logout(page)

    ok(not errors, f"нет ошибок JS ({errors[:2]})")
    browser.close()

print(f"\nE2E этап 3: {sum(r.startswith('ok') for r in results)} проверок пройдено")
