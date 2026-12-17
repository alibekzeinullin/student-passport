"""E2E: SAT этап 9 — типы тестов, авто-практисы и перерешивание, одобрение учителей Math/Verbal, пропуски с темой, инфосессии.
После e2e_sat1–9."""
import json
import os
import re
import ssl
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(E2E_DIR, "..", ".."))
if "ANON" not in os.environ:
    os.environ["ANON"] = next(l.split("=", 1)[1].strip() for l in open(E2E_DIR + "/keys.env") if l.startswith("ANON="))
BASE = "http://localhost:3000"
API = "https://e2e.supabase.co"
CTX = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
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
    page.goto(BASE + "/dashboard" if "/test/" in page.url else page.url)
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
        headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}", "content-type": "application/json"},
        method=method,
    )
    try:
        r = urllib.request.urlopen(req, context=CTX)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()



def q1(s: str) -> str:
    return sql(s)


G = sql("select id from groups where name='SAT-3B'")
TIMUR = sql("select id from students where first_name='Тимур'")
ERLAN = sql("select id from auth.users where email like 'erlan%'")
DANA = sql("select id from auth.users where email like 'dana%'")
for email, pw in [("erlan.saparov", "Erlan-New-2026"), ("dana.erlanova", "Dana-New-2026")]:
    subprocess.run(["su", "postgres", "-c", f"psql -d e2e -qc \"update auth.users set encrypted_password=crypt('{pw}', gen_salt('bf')), raw_user_meta_data = raw_user_meta_data - 'must_change_password' where email like '{email}%'\""])

# Учитель Math — Ерлан, учитель Verbal — Дана
sql(f"update group_staff set ends_on = current_date - 1 where group_id='{G}' and role='teacher' and ends_on is null and starts_on < current_date")
sql(f"delete from group_staff where group_id='{G}' and role='teacher' and starts_on >= current_date")
sql(f"insert into group_staff (group_id, user_id, role, starts_on, subject) values ('{G}', '{ERLAN}', 'teacher', current_date, 'math'), ('{G}', '{DANA}', 'teacher', current_date, 'verbal')")

# Практис на сайте: 3 вопроса по Percentages
PT = sql("insert into online_tests (title, kind, teacher_note) values ('Practice: Percentages', 'practice', 'Взяли из Khan Academy, урок 4') returning id")
PS = sql(f"insert into test_sections (test_id, position, title, section, minutes, calculator) values ('{PT}', 1, 'Math — Практис', 'math', 10, true) returning id")
sql(f"""insert into test_questions (section_id, position, kind, stem, options, answer, topic_id, points)
        select '{PS}', x.p, x.k, x.s, x.o::jsonb, x.a, (select id from sat_topics where name='Percentages'), 1
        from (values (1, 'choice', 'What is 10% of 50?', '[\\"5\\", \\"10\\", \\"15\\", \\"20\\"]', 'A'),
                     (2, 'choice', 'What is 20% of 50?', '[\\"5\\", \\"10\\", \\"15\\", \\"20\\"]', 'B'),
                     (3, 'input', 'What is 50% of 10?', '[]', '5')) x(p, k, s, o, a)""")
PA = sql(f"insert into test_assignments (test_id, group_id, opens_at, gated) values ('{PT}', '{G}', now() - interval '1 minute', false) returning id")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ru-RU").new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Заметка учителя видна в списке тестов, ученикам — нет
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/tests")
    expect(page.get_by_text("для учителей: Взяли из Khan Academy, урок 4")).to_be_visible()
    expect(page.locator("a", has_text="Practice: Percentages").get_by_text("Practice", exact=True)).to_be_visible()
    page.goto(BASE + "/admin/groups")
    page.get_by_role("button", name=re.compile("^SAT-3B")).first.click()
    expect(page.get_by_text("Ерлан Сапаров", exact=False).first).to_be_visible()
    ok(page.locator("p", has_text="Math:").filter(has_text="Ерлан Сапаров").count() >= 1, "в группе видно учителя Math и учителя Verbal")
    logout(page)

    tt = token("timur@students.todayscholars.local", "Stud-1234")
    code, body = rest("POST", "/rest/v1/rpc/my_tests", tt, {})
    ok(code == 200 and "Khan" not in body and '"kind":"practice"' in body.replace(" ", ""), "ученик видит тип теста, но не заметку учителя")

    # 2. Ученик решает практис — результат сам попадает в «Практисы»; потом перерешивает
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    row = page.locator("li", has_text="Practice: Percentages")
    expect(row.get_by_text("Practice", exact=True)).to_be_visible()
    row.get_by_role("button", name="Начать").click()
    page.wait_for_url(re.compile(r"/test/"))
    page.get_by_role("radio", name=re.compile("^A")).click()  # верно
    page.get_by_role("button", name="Next", exact=True).click()
    page.get_by_role("radio", name=re.compile("^A")).click()  # неверно
    page.get_by_role("button", name="Next", exact=True).click()
    page.locator("input[id^=ans-]").fill("4")  # неверно
    page.wait_for_timeout(900)
    page.get_by_role("button", name="Next", exact=True).click()
    page.get_by_role("button", name="Submit").click()
    expect(page.get_by_text("Knowledge and Skills")).to_be_visible()
    expect(page.get_by_text("Problem-Solving and Data Analysis")).to_be_visible()
    ok(sql(f"select p.max_score||'/'||r.correct||'/'||r.attempt from practices p join practice_results r on r.practice_id=p.id where p.assignment_id='{PA}' and r.student_id='{TIMUR}'") == "3/1/1", "практис сам попал в «Практисы»: 1 из 3, попытка 1")
    page.goto(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    page.locator("li", has_text="Practice: Percentages").get_by_role("button", name="Перерешать").click()
    page.wait_for_url(re.compile(r"/test/"))
    page.get_by_role("radio", name=re.compile("^A")).click()
    page.get_by_role("button", name="Next", exact=True).click()
    page.get_by_role("radio", name=re.compile("^B")).click()
    page.get_by_role("button", name="Next", exact=True).click()
    page.locator("input[id^=ans-]").fill("5")
    page.wait_for_timeout(900)
    page.get_by_role("button", name="Next", exact=True).click()
    page.get_by_role("button", name="Submit").click()
    expect(page.get_by_text("Knowledge and Skills")).to_be_visible()
    ok(sql(f"select r.correct from practices p join practice_results r on r.practice_id=p.id where p.assignment_id='{PA}' and r.student_id='{TIMUR}' and r.attempt=2") == "3", "перерешивание: 3 из 3, попытка 2")
    code, body = rest("POST", "/rest/v1/rpc/start_test", tt, {"p_assignment": PA, "p_code": None, "p_retake": True})
    ok(code == 200, "повторный вызов перерешивания возвращает ту же попытку")
    ok(sql(f"select count(*) from test_attempts where assignment_id='{PA}' and student_id='{TIMUR}'") == "2", "перерешать можно только один раз")
    page.goto(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    expect(page.locator("li", has_text="Practice: Percentages").get_by_text("Перерешал: 3 / 3")).to_be_visible()
    logout(page)

    # 3. Full mock: одобряют учитель Math и учитель Verbal, потом перенос в моки
    FT = sql("insert into online_tests (title, kind) values ('Full Mock E', 'full_mock') returning id")
    VS = sql(f"insert into test_sections (test_id, position, title, section, minutes) values ('{FT}', 1, 'RW 1', 'verbal', 30) returning id")
    MS = sql(f"insert into test_sections (test_id, position, title, section, minutes, calculator) values ('{FT}', 2, 'Math 1', 'math', 30, true) returning id")
    VQ = sql(f"insert into test_questions (section_id, position, stem, options, answer, points) values ('{VS}', 1, 'v', jsonb_build_array('a','b'), 'A', 1) returning id")
    MQ = sql(f"insert into test_questions (section_id, position, stem, options, answer, points) values ('{MS}', 1, 'm', jsonb_build_array('a','b'), 'A', 1) returning id")
    FA = sql(f"insert into test_assignments (test_id, group_id, opens_at, gated) values ('{FT}', '{G}', now() - interval '1 hour', false) returning id")
    AT = sql(f"insert into test_attempts (assignment_id, test_id, student_id, current_position, finished_at) values ('{FA}', '{FT}', '{TIMUR}', 2, now()) returning id")
    sql(f"insert into test_answers (attempt_id, question_id, answer, is_correct, points_awarded) values ('{AT}', '{VQ}', 'A', true, 1), ('{AT}', '{MQ}', 'B', false, 0)")
    te = token("erlan.saparov@students.todayscholars.local", "Erlan-New-2026")
    # тест оценили (как score_attempt после сдачи) — баллы сами уходят в результаты, без одобрений
    sql(f"update test_attempts set score = 1, max_score = 2 where id = '{AT}'")
    ok(sql(f"select r.verbal||'/'||r.math from mock_results r join test_assignments a on a.mock_id=r.mock_id where a.id='{FA}'") == "800/200", "Full mock сам попал в результаты: Verbal 1/1 → 800, Math 0/1 → 200")
    ok(sql(f"select m.kind || '|' || m.title from mocks m join test_assignments a on a.mock_id = m.id where a.id='{FA}'") == "full|Full Mock E (онлайн)", "мок группы создан сам: Full Mock E (онлайн)")
    # учитель поправил балл (пересчёт) — таблица обновляется
    sql(f"update test_answers set points_awarded = 1, is_correct = true where attempt_id = '{AT}' and question_id = '{MQ}'")
    code, body = rest("POST", "/rest/v1/rpc/transfer_test_to_mock", te, {"p_assignment": FA})
    ok(code < 300 and sql(f"select r.math from mock_results r join test_assignments a on a.mock_id=r.mock_id where a.id='{FA}'") == "800", "«Обновить в таблице» пересобирает баллы без одобрений")
    sql(f"update test_answers set points_awarded = 0, is_correct = false where attempt_id = '{AT}' and question_id = '{MQ}'")
    sql(f"update test_attempts set score = 1 where id = '{AT}'")
    ok(sql(f"select r.math from mock_results r join test_assignments a on a.mock_id=r.mock_id where a.id='{FA}'") == "200", "после пересчёта балла таблица снова обновилась сама")

    login(page, "dana.erlanova", "Dana-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(f"{BASE}/admin/tests/{FT}")
    page.get_by_role("tab", name=re.compile("Результаты")).click()
    sec = page.get_by_label("Результаты в таблице")
    expect(sec.get_by_text("✓ в таблице результатов")).to_be_visible()
    ok(sec.get_by_role("button", name="Одобрить").count() == 0, "одобрений больше нет — только статус и «Обновить в таблице»")
    logout(page)

    # 4. Пропуск занятия с темой — в «Требует внимания»; инфосессия — у ученика в расписании
    L = sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, topic, kind) values ('{G}', current_date - 1, '10:00', 90, 'Math', 'Circles', 'lesson') returning id")
    sql(f"insert into lesson_marks (lesson_id, student_id, attendance) values ('{L}', '{TIMUR}', 'absent')")
    sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title, kind) values ('{G}', current_date + 1, '18:00', 60, 'Как устроен SAT', 'info_session')")
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    att = page.get_by_label("Требует внимания")
    expect(att.get_by_text("Пропустили тему")).to_be_visible()
    expect(att.get_by_text("пропустил(а): Circles", exact=False)).to_be_visible()
    logout(page)
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    expect(page.get_by_text("Инфосессия · Как устроен SAT")).to_be_visible()
    ok(page.get_by_label("Цвета").get_by_text("Инфосессия").count() == 1, "в расписании ученика инфосессия своим цветом")

    ok(not errors, f"нет ошибок JS: {errors[:3]}")
    browser.close()

print(f"E2E SAT этап 9: {sum(1 for r in results if r.startswith('ok'))} проверок пройдено")
