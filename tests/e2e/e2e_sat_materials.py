"""E2E: раздел «Материалы» SAT. Учитель загружает папку уроков, собирает домашку через ИИ (поддельный Claude :3998), выдаёт базу группе;
ученик видит только открытые уроки, листает PDF на сайте, решает домашку (после срока — «поздно»); отмена занятия сдвигает темы.
После e2e_sat1–12."""
import shutil
import json
import os
import re
import ssl
import subprocess
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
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
    page.get_by_role("button", name="Выйти").first.click()
    page.wait_for_url(BASE + "/")


def rpc(name: str, tok: str, body: dict) -> tuple[int, str]:
    req = urllib.request.Request(API + f"/rest/v1/rpc/{name}", data=json.dumps(body).encode(), headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tok}", "content-type": "application/json"}, method="POST")
    try:
        r = urllib.request.urlopen(req, context=CTX)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def token(email: str, password: str) -> str:
    req = urllib.request.Request(API + "/auth/v1/token?grant_type=password", data=json.dumps({"email": email, "password": password}).encode(), headers={"apikey": os.environ["ANON"], "content-type": "application/json"})
    return json.loads(urllib.request.urlopen(req, context=CTX).read())["access_token"]


def pdf(path: str, w: int, h: int, texts: list[str]):
    n = len(texts)
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(n))
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", f"<</Type/Pages/Kids[{kids}]/Count {n}>>".encode(), b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, t in enumerate(texts):
        c = f"BT /F1 {w // 18} Tf {w // 12} {h - h // 4} Td ({t}) Tj ET".encode()
        objs.append(f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {w} {h}]/Resources<</Font<</F1 3 0 R>>>>/Contents {5 + 2 * i} 0 R>>".encode())
        objs.append(b"<</Length %d>>stream\n" % len(c) + c + b"\nendstream")
    out, off = b"%PDF-1.4\n", []
    for i, o in enumerate(objs):
        off.append(len(out))
        out += b"%d 0 obj" % (i + 1) + o + b"endobj\n"
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % a for a in off)
    out += b"trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % (len(objs) + 1, x)
    open(path, "wb").write(out)


DIR = "/tmp/e2e-mat/Verbal"
shutil.rmtree("/tmp/e2e-mat", ignore_errors=True)
for d in ("1. Words in Context", "2. Transitions", "3. Boundaries"):
    os.makedirs(f"{DIR}/{d}")
    pdf(f"{DIR}/{d}/Презентация.pdf", 960, 540, ["Slide 1", "Slide 2", "Slide 3"])
pdf(f"{DIR}/1. Words in Context/Classwork.pdf", 595, 842, ["Page 1", "Page 2"])
pdf(f"{DIR}/1. Words in Context/ДЗ.pdf", 595, 842, ["Homework"])
open(f"{DIR}/3. Boundaries/old.pptx", "wb").write(b"x")

G = sql("select id from groups where name='SAT-3B'")
TZ = timezone(timedelta(hours=5))
now = datetime.now(TZ)
# свои занятия Verbal: 3 часа назад, через сутки, двое, трое; занятия по расписанию на время теста убираем
sql("delete from material_bases")
sql("delete from test_assignments where auto_subject is not null")
sql(f"update schedule_slots set title='E2E окно' where group_id='{G}' and title='Verbal'")
sql(f"delete from lessons where group_id='{G}' and title in ('Verbal','E2E-MAT Verbal') and lesson_date >= current_date - 2")
L = []
for h in (-3, 24, 48, 72):
    t = now + timedelta(hours=h)
    L.append(sql(f"insert into lessons (group_id, lesson_date, starts_at, duration_min, title) values ('{G}', '{t.date().isoformat()}', '{t.strftime('%H:%M')}', 60, 'E2E-MAT Verbal') returning id"))
topic = lambda i: sql(f"select coalesce(m.topic,'-') from lessons l left join lesson_materials lm on lm.lesson_id=l.id left join material_lessons m on m.id=lm.material_id where l.id='{L[i]}'")

srv = subprocess.Popen(["node", E2E_DIR + "/fake-anthropic.mjs"])
time.sleep(1)
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
        page = browser.new_context(viewport={"width": 1500, "height": 1000}, locale="ru-RU").new_page()
        page.on("dialog", lambda d: d.accept())
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        shot = lambda pg, n: pg.screenshot(path=f"{E2E_DIR}/shots/mat-{n}.png", full_page=True)

        # 1. База: папка с уроками
        login(page, "erlan.saparov", "Erlan-New-2026")
        page.wait_for_url(re.compile(r"/admin"))
        page.get_by_role("link", name="Материалы").click()
        page.wait_for_url(BASE + "/admin/materials")
        page.get_by_role("link", name="База уроков", exact=True).click()
        page.get_by_label("Название", exact=True).fill("Verbal E2E")
        page.get_by_role("button", name="Создать").click()
        expect(page.get_by_text("Уроков пока нет")).to_be_visible()
        page.get_by_label("Папка с уроками").set_input_files(DIR)
        prev = page.get_by_role("region", name="Проверьте папку")
        expect(prev).to_contain_text("уроков 3")
        expect(prev).to_contain_text("сохраните как PDF")
        expect(prev.get_by_label("Тема урока 1")).to_have_value("Words in Context")
        expect(prev.get_by_label("Вид файла Classwork.pdf")).to_have_value("task")
        expect(prev.get_by_label("Вид файла ДЗ.pdf")).to_have_value("homework")
        shot(page, "folder")
        prev.get_by_role("button", name="Добавить в базу").click()
        expect(page.get_by_text("Добавлено уроков: 3")).to_be_visible(timeout=30000)
        ok(sql("select string_agg(topic, '|' order by position) from material_lessons") == "Words in Context|Transitions|Boundaries", "папка → три урока по порядку, номера убраны, PowerPoint — с подсказкой")
        ok(sql("select string_agg(kind || coalesce(pages::text, '?'), ',' order by kind) from material_files f join material_lessons m on m.id = f.lesson_id where m.position = 1") == "homework1,slides3,task2", "файлы разложены: презентация, задание, исходник домашки; страницы посчитаны")

        # 2. Домашка через ИИ; без проверки не выдаётся
        page.get_by_role("list").get_by_role("button", name=re.compile("Words in Context")).click()
        ed = page.get_by_role("region", name="Урок 1")
        ed.get_by_role("button", name=re.compile("Собрать из «ДЗ»")).click()
        expect(ed.get_by_text(re.compile("заданий: 5"))).to_be_visible(timeout=90000)
        expect(ed.get_by_text(re.compile("пока не получат"))).to_be_visible()
        ed.get_by_role("button", name="Открыть").first.click()
        expect(ed.locator("canvas[data-page='1']")).to_be_visible(timeout=20000)
        shot(page, "base")

        # 3. Выдать группе
        page.get_by_role("link", name="Уроки групп").click()
        page.get_by_role("button", name="SAT-3B").click()
        page.get_by_role("button", name="Выдать базу").first.click()
        form = page.get_by_role("group", name="Выдать Verbal")
        form.get_by_label("Начиная с даты").fill((now - timedelta(hours=3)).date().isoformat())
        form.get_by_role("button", name="Выдать группе").click()
        expect(page.get_by_text(re.compile("база выдана группе SAT-3B"))).to_be_visible()
        ok([topic(i) for i in range(4)] == ["Words in Context", "Transitions", "Boundaries", "-"], "уроки встали на занятия по порядку, лишнее занятие — без урока")
        ok(sql("select count(*) from test_assignments where auto_subject='verbal'") == "0", "непроверенная домашка группе не выдана")
        page.get_by_role("link", name="База уроков", exact=True).click()
        page.get_by_role("list").get_by_role("button", name=re.compile("Words in Context")).click()
        ed.get_by_role("button", name="Проверено, выдавать").click()
        expect(ed.get_by_text(re.compile("получит её сама"))).to_be_visible()
        AS = sql("select id from test_assignments where auto_subject='verbal'")
        when = lambda i: sql(f"select lesson_start_at(lesson_date, starts_at) from lessons where id='{L[i]}'")
        ok(sql(f"select closes_at from test_assignments where id='{AS}'") == when(1) and sql(f"select opens_at <= now() from test_assignments where id='{AS}'") == "t", "после проверки домашка выдана: открыта после занятия, срок — следующее занятие Verbal")

        # 4. Ученик: только открытый урок
        st = browser.new_context(viewport={"width": 390, "height": 844}, locale="ru-RU", is_mobile=True, has_touch=True, device_scale_factor=2).new_page()
        st.on("pageerror", lambda e: errors.append(str(e)))
        st.on("dialog", lambda d: d.accept())
        login(st, "timur", "Stud-1234")
        st.wait_for_url(BASE + "/dashboard")
        st.get_by_role("link", name="Материалы").click()
        st.wait_for_url(BASE + "/dashboard/materials")
        card = st.get_by_role("article", name=re.compile("^Verbal"))
        expect(card).to_contain_text("Words in Context")
        expect(card).to_contain_text("сдать до")
        expect(st.get_by_text(re.compile("Следующий урок"))).to_be_visible()
        ok(card.count() == 1 and st.get_by_text("Transitions").count() == 0, "ученик видит только пройденный урок; следующий — датой, без темы")
        ok(st.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "телефон: ничего не шире экрана")
        shot(st, "student")
        tt = token("timur@students.todayscholars.local", "Stud-1234")
        code, body = rpc("my_materials", tt, {})
        ok(code == 200 and "Transitions" not in body and "ДЗ" not in body, "и через API будущие уроки и исходник домашки не отдаются")
        path = lambda pos, kind: sql(f"select f.path from material_files f join material_lessons m on m.id=f.lesson_id where m.position={pos} and f.kind='{kind}'")
        can = lambda pos, kind: rpc("can_read_material", tt, {"p_path": path(pos, kind)})[1]
        ok([can(1, "slides"), can(1, "task"), can(1, "homework"), can(2, "slides")] == ["true", "true", "false", "false"], "права на файлы: открытый урок — да, исходник домашки и следующий урок — нет")
        tables = [urllib.request.urlopen(urllib.request.Request(API + f"/rest/v1/{x}?select=*", headers={"apikey": os.environ["ANON"], "authorization": f"Bearer {tt}"}), context=CTX).read() for x in ("material_lessons", "material_files", "lesson_materials", "group_material_plans")]
        ok(all(x == b"[]" for x in tables), "таблицы раздела ученику не видны")

        card.get_by_role("link", name=re.compile("Презентация")).click()
        expect(st.locator("canvas[data-page='1']")).to_be_visible(timeout=20000)
        st.get_by_role("button", name="Следующий слайд").click()
        expect(st.locator("canvas[data-page='2']")).to_be_visible(timeout=10000)
        expect(st.get_by_role("status")).to_have_text("2 из 3")
        shot(st, "slides")
        st.get_by_role("button", name="Задание с урока").click()
        expect(st.get_by_role("img", name=re.compile("страница 1 из 2"))).to_be_visible(timeout=20000)
        shot(st, "task")
        ok(True, "презентация листается, задание открывается — прямо на сайте")
        st.goto(f"{BASE}/dashboard/materials/{L[1]}")
        expect(st.get_by_text("Этот урок пока закрыт", exact=False)).to_be_visible()
        ok(True, "по прямой ссылке закрытый урок не открывается")

        # 5. Домашка в срок
        st.goto(BASE + "/dashboard/materials")
        card.get_by_role("link", name="Решить").click()
        st.get_by_role("button", name="Начать").click()
        st.get_by_role("listitem", name="Задание 1").get_by_role("button", name=re.compile("^B")).click()
        expect(st.get_by_text("ответы сохраняются сами")).to_be_visible()
        st.get_by_role("button", name="Сдать").click()
        expect(st.get_by_role("status")).to_contain_text("Сдано")
        st.goto(BASE + "/dashboard/materials")
        expect(card).to_contain_text("Домашка сдана: 1 из 5")
        expect(card).to_contain_text("ответы откроются после")
        page.get_by_role("link", name="Уроки групп").click()
        tc = page.get_by_role("article", name=re.compile("^Verbal")).filter(has_text="Words in Context")
        expect(tc).to_contain_text("Сдали 1 из")
        expect(tc).to_contain_text("чаще ошибаются в №")
        shot(page, "group")
        ok(True, "у учителя: сколько сдали, средний и трудные задания")

        # 6. Отмена занятия: тема и срок переходят дальше; открыть раньше и закрыть; сменить урок
        sql(f"update lessons set status='cancelled' where id='{L[1]}'")
        ok([topic(i) for i in range(4)] == ["Words in Context", "-", "Transitions", "Boundaries"], "отменили занятие — темы сдвинулись")
        ok(sql(f"select closes_at from test_assignments where id='{AS}'") == when(2), "и срок домашки тоже")
        page.reload()
        nx = page.get_by_role("article", name=re.compile("^Verbal")).filter(has_text="Transitions")
        nx.get_by_role("button", name="Открыть сейчас").click()
        expect(nx.get_by_text("открыт раньше занятия")).to_be_visible()
        ok(can(2, "slides") == "true", "учитель открыл урок раньше — ученик видит")
        nx.get_by_role("button", name="Закрыть обратно").click()
        expect(nx.get_by_text(re.compile("ученики не видят"))).to_be_visible()
        ok(can(2, "slides") == "false", "закрыл обратно — снова не видит")
        nx.get_by_role("button", name="Сменить урок").click()
        nx.get_by_label("Урок на это занятие").select_option(label="3. Boundaries")
        expect(page.get_by_text("Следующие уроки идут по порядку", exact=False)).to_be_visible()
        ok([topic(2), topic(3)] == ["Boundaries", "-"], "сменил урок — дальше по порядку после него")

        # 7. После срока: сдать можно, с пометкой; ответы — только после сдачи
        sql(f"update test_assignments set opens_at = now() - interval '3 hours', closes_at = now() - interval '1 hour', deadline_manual = true where id='{AS}'")
        st.goto(BASE + "/dashboard/materials")
        expect(card).to_contain_text("ошибки в № 2, 3, 4, 5")
        expect(card.get_by_role("link", name="Мои ошибки")).to_be_visible()
        shot(st, "done")
        sql(f"delete from test_attempts where assignment_id='{AS}'")
        code, body = rpc("hw_view", tt, {"p_assignment": AS})
        ok(code == 200 and all(q["key"] is None for q in json.loads(body)["questions"]), "после срока, не сдав, ответов не увидеть")
        st.reload()
        expect(card).to_contain_text("сдать ещё можно")
        card.get_by_role("link", name="Решить").click()
        expect(st.get_by_text(re.compile("пометка «поздно»"))).to_be_visible()
        st.get_by_role("button", name="Начать").click()
        st.get_by_role("listitem", name="Задание 1").get_by_role("button", name=re.compile("^B")).click()
        expect(st.get_by_text("ответы сохраняются сами")).to_be_visible()
        st.get_by_role("button", name="Сдать").click()
        expect(st.get_by_text("сдано поздно")).to_be_visible()
        expect(st.get_by_role("listitem", name="Задание 3")).to_contain_text("неверно · ответ")
        TEST = sql(f"select test_id from test_assignments where id='{AS}'")
        page.goto(f"{BASE}/admin/sat-homework/{TEST}")
        expect(page.locator("tr", has_text="Ахметов Тимур")).to_contain_text("поздно")
        ok(True, "сдал после срока — «поздно» у ученика и у учителя, ответы открылись")
        # домашку до открытия не увидеть даже по номеру
        sql(f"update test_assignments set opens_at = now() + interval '1 day', closes_at = now() + interval '2 days' where id='{AS}'")
        code, body = rpc("hw_view", tt, {"p_assignment": AS})
        ok(code >= 400 and "ещё не открыта" in body, "домашка до открытия закрыта и через API")
        code, body = rpc("save_group_plan", tt, {"p_group": G, "p_subject": "verbal", "p_base": None, "p_start": None, "p_from": now.date().isoformat(), "p_mode": "start"})
        ok(code >= 400, "ученик не может менять план группы")
        ok(not errors, f"без ошибок на страницах {errors[:2]}")
        browser.close()
finally:
    srv.terminate()
    sql(f"delete from lessons where title='E2E-MAT Verbal'")
    sql("delete from material_bases")
    sql("delete from online_tests where id in (select test_id from test_assignments where auto_subject='verbal')")
    sql(f"update schedule_slots set title='Verbal' where group_id='{G}' and title='E2E окно'")
print(f"E2E Материалы SAT: {len(results)} проверок пройдено")
