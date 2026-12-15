"""E2E: «Результаты» — вкладки Mock / Practice / Partial Mock Tests, частичный мок, заметки office hours, точки только у зоны риска. После e2e_sat1–12."""
import json
import os
import re
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
API = "https://e2e.supabase.co"
results: list[str] = []


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


def ok(cond: bool, msg: str):
    results.append(("ok   " if cond else "FAIL ") + msg)
    print(results[-1], flush=True)
    if not cond:
        raise SystemExit(1)


def anon() -> str:
    for line in open(E2E_DIR + "/keys.env"):
        if line.startswith("ANON="):
            return line.split("=", 1)[1].strip()
    return ""


def call(path: str, body: dict, token: str | None = None) -> tuple[int, str]:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    h = {"apikey": anon(), "content-type": "application/json"}
    if token:
        h["authorization"] = "Bearer " + token
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers=h, method="POST")
    try:
        r = urllib.request.urlopen(req, context=ctx)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def login(page, name: str, pw: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(name)
    page.get_by_placeholder("Введите пароль").fill(pw)
    page.get_by_role("button", name="Войти").click()




G = sql("select id from groups where name='SAT-3B'")
TIMUR = sql("select id from students where first_name='Тимур' and last_name='Ахметов'")
PT = "Partial E2E"
# чистый старт
sql(f"delete from mocks where title = '{PT}'")
sql("delete from sat_comments where body like 'Неделя 99%'")
ok(bool(G and TIMUR), "есть группа SAT-3B и ученик Тимур")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1000}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))

    # 1. Частичный мок заводится во вкладке «Моки»
    page.goto(BASE + "/admin/results")
    page.get_by_role("tab", name="Моки").click()
    page.get_by_role("button", name="+ Мок").click()
    page.locator("#nm-kind").select_option("partial")
    ok(page.locator("#nm-title").input_value().startswith("Partial"), "для частичного мока название по умолчанию «Partial N»")
    page.locator("#nm-title").fill(PT)
    page.get_by_role("button", name="Создать").click()
    expect(page.get_by_text(f"{PT} добавлен")).to_be_visible()
    M = sql(f"select id from mocks where title='{PT}'")
    ok(sql(f"select kind from mocks where id='{M}'") == "partial", "мок сохранён как partial")
    # только Math — частичный мок можно внести одной частью
    sql(f"insert into mock_results (mock_id, student_id, math) values ('{M}', '{TIMUR}', 610)")

    # 2. Таблица группы — три вкладки
    page.reload()
    page.get_by_role("tab", name="Таблица группы").click()
    page.locator("#res-group").select_option(value=G)
    tabs = page.get_by_role("tablist", name="Вид результатов")
    expect(tabs.get_by_role("tab")).to_have_count(3)
    ok(tabs.get_by_role("tab", name=re.compile("^Mock Tests")).get_attribute("aria-selected") == "true", "по умолчанию открыты Mock Tests")
    timur = page.locator("tbody tr", has_text="Ахметов Тимур")
    ok(timur.get_by_text("610", exact=True).count() == 0, "частичного мока нет среди полных")
    page.screenshot(path=E2E_DIR + "/shots/results-mocks.png", full_page=True)
    tabs.get_by_role("tab", name=re.compile("Partial Mock Tests")).click()
    expect(page.get_by_role("columnheader", name=re.compile(PT))).to_be_visible()
    expect(timur.get_by_text("610", exact=True)).to_be_visible()
    expect(timur.get_by_text("M 610")).to_be_visible()
    ok(True, "Partial Mock Tests: частичный мок, сданная часть (только Math)")
    page.screenshot(path=E2E_DIR + "/shots/results-partial.png", full_page=True)
    tabs.get_by_role("tab", name=re.compile("Practice Tests")).click()
    ok(page.get_by_role("columnheader", name=re.compile(PT)).count() == 0, "в Practice Tests моков нет")
    page.screenshot(path=E2E_DIR + "/shots/results-practice.png", full_page=True)

    # 3. Точки у имён: только красная (зона риска)
    colors = page.locator("tbody tr td:first-child button span[aria-hidden]").evaluate_all("els => els.map(e => getComputedStyle(e).backgroundColor)")
    ok(all(c in ("rgba(0, 0, 0, 0)", "rgb(192, 57, 43)") for c in colors), f"точки: только красные у зоны риска ({set(colors)})")

    # 4. Заметки «Неделя N · …» — в блоке Office hours, не в комментариях
    sql(f"insert into sat_comments (student_id, visibility, body, section, author_name) values ('{TIMUR}', 'team', 'Неделя 99 · Verbal' || chr(10) || '- заметка с office hours', 'office_hours', 'Касым ұстаз')")
    page.reload()
    page.locator("#res-group").select_option(value=G)
    page.locator("tbody tr", has_text="Ахметов Тимур").get_by_role("button", name="Ахметов Тимур").click()
    oh = page.locator("div", has=page.get_by_text(re.compile("^Office hours"))).filter(has_text="Неделя 99 · Verbal").last
    expect(oh).to_be_visible()
    expect(oh.get_by_text("- заметка с office hours")).to_be_visible()
    ok(page.locator("li", has_text="Только для команды").filter(has_text="Неделя 99").count() == 0, "заметка office hours — в блоке Office hours, не в общих комментариях")
    # новая заметка прямо в office hours
    page.get_by_label("Комментарий").fill("Неделя 99 · Math\n- новая заметка")
    page.get_by_label("в office hours").check()
    page.get_by_role("button", name="Добавить", exact=True).click()
    expect(page.get_by_text("Комментарий добавлен")).to_be_visible()
    ok(sql("select section || '|' || visibility from sat_comments where body like 'Неделя 99 · Math%'") == "office_hours|team", "новая заметка сохраняется в office hours, видит только команда")
    expect(page.get_by_text("- новая заметка")).to_be_visible()
    page.get_by_text("- новая заметка").scroll_into_view_if_needed()
    page.screenshot(path=E2E_DIR + "/shots/results-oh.png")

    # 5. Частичный мок не влияет на место ученика
    token = json.loads(call("/auth/v1/token?grant_type=password", {"email": "timur@students.todayscholars.local", "password": "Stud-1234"})[1]).get("access_token")
    code, body = call("/rest/v1/rpc/my_mock_rank", {"p_student": TIMUR}, token)
    ok(code == 200 and PT not in body, f"место в группе — по полному моку, не по частичному ({code})")

    # 6. Partial mock с сайта → «Перенести в Partial Mock Tests» (только Verbal)
    sql("delete from mocks where title = 'PM E2E (онлайн)'")
    sql("delete from online_tests where title = 'PM E2E'")
    TT = sql("insert into online_tests (title, kind) values ('PM E2E', 'partial_mock') returning id")
    SEC = sql(f"insert into test_sections (test_id, position, title, section) values ('{TT}', 1, 'Verbal 1', 'verbal') returning id")
    Q1 = sql(f"insert into test_questions (section_id, position, stem, answer, points) values ('{SEC}', 1, 'q1', 'A', 1) returning id")
    Q2 = sql(f"insert into test_questions (section_id, position, stem, answer, points) values ('{SEC}', 2, 'q2', 'B', 1) returning id")
    AS = sql(f"insert into test_assignments (test_id, group_id) values ('{TT}', '{G}') returning id")
    AT = sql(f"insert into test_attempts (assignment_id, test_id, student_id, finished_at) values ('{AS}', '{TT}', '{TIMUR}', now()) returning id")
    sql(f"insert into test_answers (attempt_id, question_id, answer, is_correct, points_awarded) values ('{AT}', '{Q1}', 'A', true, 1), ('{AT}', '{Q2}', 'C', false, 0)")
    head = json.loads(call("/auth/v1/token?grant_type=password", {"email": "alibek@students.todayscholars.local", "password": "Admin-1234"})[1]).get("access_token")
    code, body = call("/rest/v1/rpc/transfer_test_to_mock", {"p_assignment": AS}, head)
    ok(code >= 400 and "одобряют" in body, f"без одобрения учителя Verbal не переносится ({code})")
    sql(f"insert into test_approvals (assignment_id, section, approved_by) select '{AS}', 'verbal', user_id from staff_members where full_name = 'Алибек Зейнуллин'")
    code, body = call("/rest/v1/rpc/transfer_test_to_mock", {"p_assignment": AS}, head)
    got = sql("select m.kind || '|' || coalesce(r.verbal::text, '-') || '|' || coalesce(r.math::text, '-') from mocks m join mock_results r on r.mock_id = m.id where m.title = 'PM E2E (онлайн)'")
    ok(code == 200 and got == "partial|500|-", f"partial mock с сайта перенесён: вид partial, Verbal 1/2 → 500, Math пусто ({code} {got} {body[:200]})")
    page.reload()
    page.locator("#res-group").select_option(value=G)
    page.get_by_role("tablist", name="Вид результатов").get_by_role("tab", name=re.compile("Partial Mock Tests")).click()
    expect(page.get_by_role("columnheader", name=re.compile("PM E2E"))).to_be_visible()
    expect(page.locator("tbody tr", has_text="Ахметов Тимур").get_by_text("V 500")).to_be_visible()
    ok(True, "перенесённый partial mock — во вкладке Partial Mock Tests")
    sql("delete from mocks where title = 'PM E2E (онлайн)'")
    sql(f"delete from online_tests where id = '{TT}'")

    sql(f"delete from mocks where id = '{M}'")
    sql("delete from sat_comments where body like 'Неделя 99%'")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E вкладки результатов: {len(results)} проверок пройдено")
