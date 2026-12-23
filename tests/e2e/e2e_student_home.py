"""E2E: главная ученика SAT и «обратите внимание» у учителя. После e2e_sat1–12.
- учитель Math пишет «сильные стороны / точки роста» (только свой предмет), ученик видит их на главной;
- расписание на главной: «17:30–19:00», «Math · учитель», только сегодня + следующий день с занятиями;
- отчёт по тесту: слишком быстро, застрял, наугад, без ответа."""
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
TIMUR = sql("select id from students where first_name='Тимур'")
DARIA = sql("select id from students where first_name='Дария'")
DAMIR = sql("select id from students where first_name='Дамир'")

# расписание: чистим будущие занятия группы и ставим Math завтра 17:30 на 90 мин, Verbal послезавтра, Math через 3 дня
sql(f"delete from lessons where group_id='{G}' and lesson_date >= current_date")
sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G}', current_date + 1, '17:30', 90, 'Math'), ('{G}', current_date + 1, '18:55', 105, 'Verbal'), ('{G}', current_date + 5, '17:30', 75, 'Math')")

# отчёт: тест из 4 вопросов, три завершённые попытки
T = sql("insert into online_tests (title, kind) values ('Practice: Attention', 'practice') returning id")
S = sql(f"insert into test_sections (test_id, position, title, section, minutes) values ('{T}', 1, 'Verbal', 'verbal', 30) returning id")
Q = [sql(f"insert into test_questions (section_id, position, stem, options, answer) values ('{S}', {i}, 'Q{i}', '[\\\"a\\\",\\\"b\\\",\\\"c\\\",\\\"d\\\"]', 'A') returning id") for i in range(1, 5)]
A = sql(f"insert into test_assignments (test_id, group_id, gated) values ('{T}', '{G}', false) returning id")


def attempt(student: str, answers: list[tuple[str, int]]):
    at = sql(f"insert into test_attempts (assignment_id, test_id, student_id, finished_at, score, max_score) values ('{A}', '{T}', '{student}', now(), {sum(1 for a, _ in answers if a == 'A')}, 4) returning id")
    for q, (ans, sec) in zip(Q, answers):
        sql(f"insert into test_answers (attempt_id, question_id, answer, is_correct, time_ms) values ('{at}', '{q}', '{ans}', {'true' if ans == 'A' else 'false' if ans else 'null'}, {sec * 1000})")


attempt(TIMUR, [("B", 5), ("C", 4), ("D", 6), ("B", 5)])  # наугад и слишком быстро
attempt(DARIA, [("A", 60), ("A", 70), ("A", 65), ("A", 55)])
attempt(DAMIR, [("A", 400), ("A", 60), ("B", 50), ("", 10)])  # застрял на 1, последний без ответа

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1500, "height": 1100}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Учитель Math: сильные стороны / точки роста Тимуру
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/results")
    sel = page.locator("#res-group")
    expect(sel).to_be_visible()
    sel.locator(f'[data-group="{G}"]').click()
    page.get_by_role("button", name="Ахметов Тимур").first.click()
    box = page.get_by_role("region", name="Сильные стороны и точки роста")
    expect(box.get_by_role("button", name="Math", exact=True)).to_have_attribute("aria-pressed", "true")
    box.get_by_label("Сильная сторона 1 (Math)").fill("Уверенно решает линейные уравнения")
    box.get_by_label("Сильная сторона 2 (Math)").fill("Быстро считает проценты")
    box.get_by_label("Точка роста 1 (Math)").fill("Геометрия: окружности")
    box.get_by_role("button", name="Сохранить Math").click()
    expect(box.get_by_role("status")).to_contain_text("Сохранено")
    ok(sql(f"select array_length(strengths,1) || '/' || array_length(growth,1) from sat_feedback where student_id='{TIMUR}' and subject='math'") == "2/1", "учитель Math сохранил 2 сильные стороны и 1 точку роста")
    box.get_by_role("button", name="Verbal", exact=True).click()
    expect(box.get_by_text("Это пишет учитель Verbal группы.")).to_be_visible()
    ok(box.get_by_label("Сильная сторона 1 (Verbal)").is_disabled(), "Verbal учителю Math только для просмотра")
    token = json.loads(call("/auth/v1/token?grant_type=password", {"email": "erlan.saparov@students.todayscholars.local", "password": "Erlan-New-2026"})[1])["access_token"]
    code, body = call("/rest/v1/rpc/sat_feedback_save", {"p_student": TIMUR, "p_subject": "verbal", "p_strengths": ["x"], "p_growth": []}, token)
    ok(code >= 400 and "Нет доступа" in body, f"({code} {body[:80]}) и через API учитель Math не пишет за Verbal")
    code, body = call("/rest/v1/rpc/sat_feedback_save", {"p_student": TIMUR, "p_subject": "math", "p_strengths": ["1", "2", "3", "4"], "p_growth": []}, token)
    ok(code >= 400, "больше трёх пунктов не сохранить")
    page.screenshot(path=E2E_DIR + "/shots/feedback-editor.png", clip={"x": 0, "y": max(0, box.bounding_box()["y"] - 20), "width": 1500, "height": 360})

    # 2. Отчёт: «Обратите внимание»
    page.goto(f"{BASE}/admin/tests/{T}")
    page.get_by_role("tab", name=re.compile("Результаты")).click()
    page.get_by_role("tab", name="Кто как ответил").click()
    att = page.get_by_role("region", name="Обратите внимание")
    expect(att).to_be_visible()
    timur = att.locator("li", has_text="Ахметов Тимур")
    expect(timur).to_contain_text("весь тест за")
    expect(timur).to_contain_text("наугад»: 4 неверных ответа")
    damir = att.locator("li", has_text="Дамир")
    expect(damir).to_contain_text("застрял: Verbal 1.1")
    expect(damir).to_contain_text("без ответа: 1")
    ok(att.locator("li", has_text="Сатова Дария").count() == 0, "у тех, кто решал нормально, отметок нет")
    ok(True, "обратите внимание: слишком быстро, наугад, застрял, без ответа")
    page.screenshot(path=E2E_DIR + "/shots/attention.png", clip={"x": 0, "y": max(0, att.bounding_box()["y"] - 20), "width": 1500, "height": 260})
    page.goto(BASE + "/")
    page.evaluate("() => localStorage.clear()")
    page.context.clear_cookies()

    # 3. Ученик: главная
    login(page, "timur", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    page.get_by_role("tab", name="SAT").click()
    fb = page.get_by_role("region", name="Сильные стороны и точки роста")
    expect(fb.get_by_text("Уверенно решает линейные уравнения")).to_be_visible()
    expect(fb.get_by_text("Геометрия: окружности")).to_be_visible()
    ok(fb.get_by_text("Math", exact=True).count() == 3, "ученик видит свои сильные стороны и точки роста с пометкой Math")
    sched = page.locator("section", has=page.get_by_role("heading", name="Расписание", exact=True))
    expect(sched.get_by_text("17:30–19:00").first).to_be_visible()
    expect(sched.get_by_text("Math · Ерлан Сапаров").first).to_be_visible()
    expect(sched.get_by_text("Verbal · Дана Ерланова").first).to_be_visible()
    ok(True, "расписание: время начала и конца, предмет и учитель")
    ok(sched.get_by_text("17:30–18:45").count() == 0, "на главной только ближайшие два дня с занятиями")
    page.screenshot(path=E2E_DIR + "/shots/student-home.png", full_page=True)
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E главная ученика: {len(results)} проверок пройдено")
