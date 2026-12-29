"""E2E: SAT этап 13 — «Сегодня без ДЗ», заявки на доп. занятие куратору, ученики добавляет/убирает только куратор
и руководитель, практис из двух секций. После e2e_sat1–11 (Ерлан — учитель SAT-3B, Дана — куратор)."""
import json
import os
import re
import ssl
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
if "ANON" not in os.environ:
    os.environ["ANON"] = next(l.split("=", 1)[1].strip() for l in open(E2E_DIR + "/keys.env") if l.startswith("ANON="))
BASE = "http://localhost:3000"
API = "https://e2e.supabase.co"
CTX = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
SHOTS = E2E_DIR + "/shots"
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


def logout(page: Page):
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def token(email: str, password: str) -> str:
    req = urllib.request.Request(
        API + "/auth/v1/token?grant_type=password",
        data=json.dumps({"email": email, "password": password}).encode(),
        headers={"apikey": os.environ["ANON"], "content-type": "application/json"},
    )
    return json.loads(urllib.request.urlopen(req, context=CTX).read())["access_token"]


def rest(method: str, path: str, tok: str, body=None) -> tuple[int, str]:
    req = urllib.request.Request(
        API + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}", "content-type": "application/json", "prefer": "return=representation"},
        method=method,
    )
    try:
        r = urllib.request.urlopen(req, context=CTX)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


G3B = sql("select id from groups where name='SAT-3B'")
TIMUR = sql("select id from students where first_name='Тимур'")
# два занятия сегодня рано утром: на первом «без ДЗ», на втором колонка ДЗ не нужна
L1 = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G3B}', current_date, '05:00', 60, 'E2E Math A') returning id")
L2 = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G3B}', current_date, '05:30', 60, 'E2E Math B') returning id")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1600, "height": 1000}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept("Practice") if d.type == "prompt" else d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Учитель: «Сегодня без ДЗ»
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    page.get_by_role("button", name=re.compile(r"05:00.*SAT-3B")).first.click()
    page.get_by_label("Сегодня без ДЗ").check()
    expect(page.get_by_text("Домашку не задаём", exact=False)).to_be_visible()
    ok(page.locator("#homework").count() == 0, "при «Сегодня без ДЗ» поле домашки скрыто")
    page.get_by_role("button", name="Всем без отметки — «был»").click()
    page.get_by_role("button", name="Сохранить отметки").click()
    expect(page.get_by_text("Отметки сохранены", exact=False)).to_be_visible()
    ok(sql(f"select no_homework from lessons where id='{L1}'") == "t", "«без ДЗ» сохранено в занятии")
    page.get_by_role("button", name="Закрыть").click()
    page.get_by_role("button", name=re.compile(r"05:30.*SAT-3B")).first.click()
    expect(page.get_by_text("ДЗ не задавали").first).to_be_visible()
    ok(page.get_by_role("group", name=re.compile("^ДЗ: ")).count() == 0, "на следующем занятии ДЗ прошлого занятия не отмечается")
    page.screenshot(path=f"{SHOTS}/sat13-no-homework.png", full_page=True)
    page.get_by_role("button", name="Закрыть").click()

    # 2. Убран обычный «доп. урок»: в форме только office hours, инфосессия и мок
    page.get_by_role("button", name="+ Добавить занятие: office hours, инфосессия, мок").click()
    opts = page.locator("#ex-kind option").all_inner_texts()
    ok("Занятие" not in opts and "Office hours" in opts, f"обычного доп. занятия в форме нет ({', '.join(opts)})")
    page.get_by_role("button", name="Отмена").click()

    # 3. Заявка на доп. занятие куратору — на главной
    page.goto(BASE + "/admin/home")
    box = page.get_by_role("region", name="Доп. занятия")
    box.get_by_role("button", name="+ Заявка на доп. занятие").click()
    box.locator("#xr-group").select_option(label="SAT-3B")
    box.locator("label", has_text="Ахметов Тимур").get_by_role("checkbox").check()
    box.locator("#xr-comment").fill("E2E: Boundaries — запятые и точка с запятой")
    box.get_by_role("button", name="Отправить куратору").click()
    expect(page.get_by_text("Заявка отправлена куратору", exact=False)).to_be_visible()
    expect(box.get_by_text("ждёт куратора")).to_be_visible()
    ok(box.get_by_role("button", name="✓ Проведено").count() == 0, "учитель не отмечает «проведено» сам")
    REQ = sql("select id from sat_extra_requests where comment like 'E2E: Boundaries%'")
    ok(bool(REQ), "заявка в базе")
    te = token("erlan.saparov@students.todayscholars.local", "Erlan-New-2026")
    code, body = rest("PATCH", f"/rest/v1/sat_extra_requests?id=eq.{REQ}", te, {"status": "done"})
    ok(sql(f"select status from sat_extra_requests where id='{REQ}'") == "new", "и через API учитель не ставит «проведено»")
    # ученик заявки не видит
    tt = token("timur@students.todayscholars.local", "Stud-1234")
    code, body = rest("POST", "/rest/v1/rpc/sat_extra_list", tt, {})
    ok(code == 200 and body.strip() == "[]", "ученик заявки не видит")
    code, body = rest("POST", "/rest/v1/sat_extra_requests", tt, {"group_id": G3B, "student_ids": [TIMUR], "comment": "x"})
    ok(code >= 400, "ученик заявку не создаёт")

    # 4. Учитель: в группе нет «Убрать», «Перевести», «Добавить ученика»
    page.goto(BASE + "/admin/groups")
    page.get_by_role("button", name=re.compile("^SAT-3B")).first.click()
    expect(page.get_by_text("Добавить, убрать или перевести ученика может куратор или руководитель.")).to_be_visible()
    ok(page.get_by_role("button", name="Убрать", exact=True).count() == 0 and page.get_by_role("button", name="Перевести", exact=True).count() == 0, "учитель не убирает и не переводит учеников")
    ok(page.get_by_text("Добавить ученика", exact=True).count() == 0, "учитель не добавляет учеников")
    page.screenshot(path=f"{SHOTS}/sat13-teacher-group.png", full_page=True)
    logout(page)

    # 5. Куратор: назначает время и отмечает «проведено»
    login(page, "dana.erlanova", "Dana-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/home")
    box = page.get_by_role("region", name="Доп. занятия")
    row = box.locator("li", has_text="E2E: Boundaries")
    expect(row.get_by_text("Ахметов Тимур")).to_be_visible()
    row.get_by_label("Время").fill("16:30")
    row.get_by_role("button", name="Назначить").click()
    expect(row.get_by_text(re.compile(r"назначено: .*16:30"))).to_be_visible()
    ok(sql(f"select status from sat_extra_requests where id='{REQ}'") == "scheduled", "куратор назначил время")
    page.screenshot(path=f"{SHOTS}/sat13-curator.png", full_page=True)
    row.get_by_role("button", name="✓ Проведено").click()
    row.get_by_label("Тема — что проходили").fill("E2E: разобрали точку с запятой")
    row.get_by_label("Общая обратная связь").fill("Понял правило, дать ещё практику")
    row.get_by_label("Длительность, минут").fill("75")
    # недописанный отчёт не пропадает, если уйти на другую страницу и вернуться
    page.get_by_role("navigation", name="Разделы").get_by_role("link", name="Результаты").click()
    page.wait_for_url(re.compile("/admin/results"))
    page.get_by_role("navigation", name="Разделы").get_by_role("link", name="Главная").click()
    expect(row.get_by_label("Тема — что проходили")).to_have_value("E2E: разобрали точку с запятой")
    ok(row.get_by_label("Длительность, минут").input_value() == "75", "черновик отчёта сохранился при переходе между страницами")
    row.get_by_role("button", name="Проведено, сохранить").click()
    expect(page.get_by_text("Доп. занятие проведено, отчёт сохранён", exact=False)).to_be_visible()
    ok(sql(f"select topic || '|' || duration_min || '|' || feedback from sat_session_reports where extra_id='{REQ}'") == "E2E: разобрали точку с запятой|75|Понял правило, дать ещё практику", "отчёт о доп. занятии: тема, длительность, обратная связь")
    ok(sql(f"select status || ' ' || (done_at is not null) from sat_extra_requests where id='{REQ}'") == "done true", "куратор отметил «проведено»")
    # куратор убирает учеников
    page.goto(BASE + "/admin/groups")
    page.get_by_role("button", name=re.compile("^SAT-3A")).first.click()
    ok(page.get_by_text("Добавить ученика", exact=True).count() == 1, "куратор добавляет учеников")
    logout(page)

    # 6. Учитель видит, что занятие проведено
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/home")
    box = page.get_by_role("region", name="Доп. занятия")
    box.get_by_role("button", name=re.compile("Проведённые · 1")).click()
    expect(box.locator("li", has_text="E2E: Boundaries").get_by_text(re.compile("✓ проведено"))).to_be_visible()
    expect(box.get_by_text("Понял правило, дать ещё практику")).to_be_visible()
    ok(True, "учитель видит отметку «проведено» и отчёт куратора")
    page.screenshot(path=f"{SHOTS}/sat13-teacher-done.png", full_page=True)
    logout(page)

    # 7. Ученик: «Домашнего задания нет» к следующему занятию
    sql(f"update lessons set homework='' where lesson_date=current_date and id <> '{L1}'")
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    hw = page.get_by_role("region", name="Домашнее задание")
    expect(hw.get_by_text("Домашнего задания нет", exact=True)).to_be_visible()
    ok(True, "ученик видит «Домашнего задания нет»")
    page.screenshot(path=f"{SHOTS}/sat13-student.png", full_page=True)
    logout(page)

    # 8. Руководитель: практис из двух секций
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/tests")
    page.locator("#new-kind").select_option("practice")
    expect(page.locator("#new-psections")).to_have_value("2")
    page.get_by_role("button", name="+ Пустой тест").click()
    page.wait_for_url(re.compile(r"/admin/tests/[0-9a-f-]+$"))
    expect(page.get_by_label("Название модуля 1")).to_have_value("Секция 1 — накопительная")
    expect(page.get_by_label("Название модуля 2")).to_have_value("Секция 2 — текущая тема")
    TEST = page.url.rsplit("/", 1)[1]
    ok(sql(f"select count(*) || ' ' || string_agg(distinct section, ',') from test_sections where test_id='{TEST}'") == "2 verbal", "пустой практис: 2 секции Verbal")
    page.screenshot(path=f"{SHOTS}/sat13-practice-2.png", full_page=True)
    logout(page)
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

# 9. Результат практиса из двух секций — отдельно по каждой секции
S1 = sql(f"select id from test_sections where test_id='{TEST}' and position=1")
S2 = sql(f"select id from test_sections where test_id='{TEST}' and position=2")
for sid, n in [(S1, 4), (S2, 3)]:
    for i in range(1, n + 1):
        sql(f"insert into test_questions (section_id, position, stem, options, answer) values ('{sid}', {i}, 'Q{i}', '[\\\"a\\\",\\\"b\\\",\\\"c\\\",\\\"d\\\"]', 'A')")
AS = sql(f"insert into test_assignments (test_id, group_id) values ('{TEST}', '{G3B}') returning id")
AT = sql(f"insert into test_attempts (assignment_id, test_id, student_id, finished_at) values ('{AS}', '{TEST}', '{TIMUR}', now()) returning id")
# секция 1: 3 из 4 верно, секция 2: 1 из 3
sql(f"insert into test_answers (attempt_id, question_id, answer, is_correct) select '{AT}', q.id, 'A', (q.section_id = '{S1}' and q.position <= 3) or (q.section_id = '{S2}' and q.position = 1) from test_questions q where q.section_id in ('{S1}', '{S2}')")
sql(f"select sync_practice('{AT}')")
got = sql(f"select string_agg(p.title || '=' || r.correct || '/' || p.max_score, '; ' order by p.title) from practices p join practice_results r on r.practice_id = p.id where p.assignment_id = '{AS}'")
ok(got == "Practice · Секция 1 — накопительная=3/4; Practice · Секция 2 — текущая тема=1/3", f"у каждой секции свой результат ({got})")
sql(f"select sync_practice('{AT}')")
ok(sql(f"select count(*) from practices where assignment_id = '{AS}'") == "2", "повторная синхронизация не плодит практисы")

print(f"\nE2E SAT этап 13: {len(results)} проверок пройдено")
