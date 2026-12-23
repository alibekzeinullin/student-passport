"""E2E: домашка менторства — группы, задание группе и ученику, сдача (ответ, ссылка, файл), ✓/½/✗ на встрече, перенос, родитель.
Можно сразу после reset.sh или после цепочки e2e_sat*."""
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




SHOTS = E2E_DIR + "/shots"
for t in ["homework_items", "homework_assignments"]:
    sql(f"delete from {t}")
sql("update enrollments set group_id=null where course_id='mentoring'")
sql("delete from groups where course_id='mentoring'")
AYLIN = sql("select id from students where first_name='Айлин'")
TIMUR = sql("select id from students where first_name='Тимур'")
ptoken = sql(f"select parent_access_token from students where id='{AYLIN}'")
if not ptoken:
    sql(f"update students set parent_access_token='hw-e2e-token' where id='{AYLIN}'")
    ptoken = "hw-e2e-token"
ok(bool(sql(f"select 1 from enrollments where student_id='{TIMUR}' and course_id='mentoring' and ends_on is null")), "Тимур — ученик менторства")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ru-RU")
    page = ctx.new_page()
    page.on("dialog", lambda d: d.accept())
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Ментор: группа «1 гр», Айлин в ней
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.get_by_role("link", name="Домашка").first.click()
    page.wait_for_url(BASE + "/admin/homework")
    expect(page.get_by_text("Групп менторства пока нет")).to_be_visible()
    page.get_by_role("tab", name="Группы менторства").click()
    page.get_by_label("Название новой группы").fill("1 гр")
    page.get_by_role("button", name="Создать группу").click()
    expect(page.get_by_role("region", name="Группы").get_by_text("1 гр · 0")).to_be_visible()
    page.get_by_label("Группа: Дуйсенова Айлин").select_option(label="1 гр")
    expect(page.get_by_role("region", name="Группы").get_by_text("1 гр · 1")).to_be_visible()
    page.screenshot(path=f"{SHOTS}/hw-groups.png", full_page=True)
    gid = sql("select id from groups where course_id='mentoring' and name='1 гр'")
    ok(sql(f"select group_id from enrollments where student_id='{AYLIN}' and course_id='mentoring' and ends_on is null") == gid, "Айлин в группе «1 гр»")
    box = page.get_by_role("region", name="Ученики по группам").get_by_text("Дуйсенова Айлин").first.bounding_box()
    ok(box is not None and box["width"] > 80, "имя ученика видно рядом с выбором группы")

    # 2. Задание: шаблон + группа «1 гр» + Тимур отдельно
    page.get_by_role("tab", name="По заданиям").click()
    page.get_by_role("button", name="+ Новое задание").click()
    form = page.get_by_role("region", name="Новое задание")
    form.get_by_role("button", name="3 цели в Vision Map", exact=True).click()
    expect(form.get_by_label("Название задания")).to_have_value("3 цели в Vision Map")
    form.get_by_role("button", name="1 гр · 1").click()
    form.get_by_role("button", name="+ отдельные ученики").click()
    form.locator("label", has_text="Ахметов Тимур").get_by_role("checkbox").check()
    expect(form.locator("label", has_text="Дуйсенова Айлин").get_by_role("checkbox")).to_be_disabled()
    form.get_by_role("button", name="Назначить · 2 ученикам").click()
    card = page.get_by_role("listitem", name="3 цели в Vision Map")
    expect(card).to_be_visible()
    expect(card.get_by_text("1 гр · 2 ученика")).to_be_visible()
    ok(sql("select count(*) from homework_items") == "2", "задание назначено двоим: группа + отдельный ученик")
    page.screenshot(path=f"{SHOTS}/hw-admin.png", full_page=True)
    logout(page)

    # 3. Права: ученик не меняет срок и отметку ментора, не видит чужое, не создаёт задания
    ta = token("aylin@students.todayscholars.local", "Stud-1234")
    item_a = sql(f"select id from homework_items where student_id='{AYLIN}'")
    item_t = sql(f"select id from homework_items where student_id='{TIMUR}'")
    code, body = rest("PATCH", f"/rest/v1/homework_items?id=eq.{item_a}", ta, {"due_date": "2030-01-01"})
    ok(code >= 400, "ученик не меняет срок задания")
    code, body = rest("PATCH", f"/rest/v1/homework_items?id=eq.{item_a}", ta, {"mentor_mark": "done"})
    ok(code >= 400, "ученик не ставит себе «принято»")
    code, body = rest("GET", f"/rest/v1/homework_items?id=eq.{item_t}&select=id", ta)
    ok(code == 200 and body.strip() == "[]", "ученик не видит чужие задания")
    aid = sql("select id from homework_assignments")
    code, body = rest("POST", "/rest/v1/homework_items", ta, {"assignment_id": aid, "student_id": AYLIN})
    ok(code >= 400, "ученик не создаёт себе задания")
    code, body = rest("POST", "/rest/v1/rpc/hw_assign", ta, {"p_title": "x", "p_description": "", "p_resource_url": "", "p_section": "none", "p_due": None, "p_group_ids": [], "p_student_ids": [AYLIN]})
    ok(code >= 400, "ученик не назначает задания")
    # хранилище: папка — только своя
    pol = sql(f"""select count(*) from pg_policies where tablename='objects' and policyname like 'homework_%'""")
    ok(pol == "3", "политики хранилища домашки на месте")

    # 4. Ученица: сдаёт ответ, ссылку и файл, отмечает «Сделано»
    login(page, "aylin", "Stud-1234")
    page.wait_for_url(BASE + "/dashboard")
    if page.get_by_role("tab", name="Менторство").count():
        page.get_by_role("tab", name="Менторство").click()
    hw = page.get_by_role("region", name="Домашка")
    task = hw.get_by_role("listitem", name="3 цели в Vision Map")
    expect(task).to_be_visible()
    expect(task.get_by_role("link", name="Открыть раздел →")).to_have_attribute("href", re.compile(r"\?tab=future#sec-vision$"))
    todo = page.get_by_role("region", name="Что нужно сделать")
    expect(todo.get_by_text("3 цели в Vision Map").first).to_be_visible()
    # домашка — после дедлайнов; сворачивается, это запоминается, ссылка на домашку раскрывает
    ok(page.evaluate("() => Boolean(document.querySelector('#sec-deadlines').compareDocumentPosition(document.querySelector('#sec-homework')) & Node.DOCUMENT_POSITION_FOLLOWING)"), "домашка стоит после дедлайнов")
    page.screenshot(path=f"{SHOTS}/hw-open.png", full_page=True)
    hw.get_by_role("button", name="Скрыть домашку").click()
    expect(task).to_be_hidden()
    page.reload()
    expect(hw.get_by_role("button", name="Раскрыть домашку")).to_be_visible()
    ok(hw.get_by_role("listitem").count() == 0, "домашка скрыта и после обновления страницы")
    page.screenshot(path=f"{SHOTS}/hw-collapsed.png", full_page=True)
    todo.get_by_text("3 цели в Vision Map").first.click()
    expect(task).to_be_visible()
    ok(True, "ссылка из «Что нужно сделать» раскрывает домашку")
    hw.get_by_role("button", name="Скрыть домашку").click()
    hw.get_by_role("button", name="Раскрыть домашку").click()
    task.get_by_role("button", name="Приложить ответ, ссылку или файл").click()
    task.get_by_label("Ответ").fill("Цели: 1) IELTS 7.0 2) олимпиада 3) волонтёрство. Не поняла, нужны ли цели на лето")
    task.get_by_role("button", name="Сохранить ответ").click()
    expect(task.get_by_role("button", name="Сохранить ответ")).to_be_disabled()
    task.get_by_label("Ссылка").fill("docs.google.com/document/d/abc")
    task.get_by_role("button", name="Добавить").click()
    expect(task.get_by_role("link", name="docs.google.com/document/d/abc")).to_be_visible()
    with open("/tmp/hw-e2e.txt", "w") as f:
        f.write("мои цели")
    task.get_by_label("Файл").set_input_files("/tmp/hw-e2e.txt")
    expect(task.get_by_role("button", name="📎 hw-e2e.txt")).to_be_visible()
    task.get_by_role("button", name="✓ Я сделал(а)").click()
    expect(task.get_by_text("✓ Сдано")).to_be_visible()
    row = sql(f"select status || '|' || jsonb_array_length(links) || '|' || jsonb_array_length(files) || '|' || (submitted_at is not null) from homework_items where id='{item_a}'")
    ok(row == "done|1|1|true", f"сдача сохранена: статус, ссылка, файл, время ({row})")
    import os as _os
    stored = sql(f"select files->0->>'path' from homework_items where id='{item_a}'")
    ok(stored.startswith(AYLIN + "/") and _os.path.exists("/tmp/e2e-storage/homework/" + stored), "файл лежит в папке ученицы")
    page.screenshot(path=f"{SHOTS}/hw-student.png", full_page=True)
    logout(page)

    # 5. Ментор: видит сдачу у ученицы, на встрече ставит ✓ и даёт новое задание
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(f"{BASE}/admin/students/{AYLIN}")
    hw = page.get_by_role("region", name="Домашка")
    task = hw.get_by_role("listitem", name="3 цели в Vision Map")
    expect(task.get_by_text("Сдано", exact=True)).to_be_visible()
    task.get_by_role("button", name="Ответ ученика").click()
    expect(task.get_by_role("link", name="docs.google.com/document/d/abc")).to_be_visible()
    expect(task.get_by_text(re.compile("Не поняла, нужны ли цели на лето"))).to_be_visible()
    task.get_by_label("Комментарий ментора").fill("Цели на лето — да, добавь одну")
    task.get_by_role("button", name="Сохранить комментарий").click()
    expect(task.get_by_text("Цели на лето — да, добавь одну").first).to_be_visible()

    page.get_by_role("navigation", name="Вкладки ученика").get_by_role("link", name="Встречи").click()
    page.get_by_role("button", name="+ Новая встреча").click()
    page.get_by_role("button", name="3 цели в Vision Map: сделал, качество 4").click()
    expect(page.get_by_label("Оценка домашки")).to_contain_text("Итог 4.5/5")
    page.get_by_label("Новое задание 1").fill("Прочитать 2 главы книги")
    page.get_by_role("button", name="Сохранить встречу").click()
    expect(page.get_by_text("Новая встреча", exact=True)).to_have_count(0, timeout=15000)
    ok(sql(f"select mentor_mark from homework_items where id='{item_a}'") == "done", "на встрече задание принято")
    ok(sql(f"select hw_amount || '|' || hw_quality5 from meetings where student_id='{AYLIN}' order by created_at desc limit 1") == "5.0|4.0", "за встречу: количество 5, качество 4")
    ok(sql(f"select quality from homework_items where id='{item_a}'") == "4", "у задания качество 4")
    ok(sql(f"select assignments_score from students where id='{AYLIN}'") == "90", "балл «Выполнение заданий» = 4.5/5 = 90")
    ok(sql(f"select count(*) from homework_items i join homework_assignments a on a.id=i.assignment_id where i.student_id='{AYLIN}' and a.title='Прочитать 2 главы книги'") == "1", "новое задание со встречи — у ученицы")
    ok(sql(f"select homework from meetings where student_id='{AYLIN}' order by created_at desc limit 1") == "Прочитать 2 главы книги", "задание записано и в журнал встречи")
    page.get_by_role("navigation", name="Вкладки ученика").get_by_role("link", name="Обзор").click()
    expect(hw.get_by_role("listitem", name="Прочитать 2 главы книги")).to_be_visible()
    # принятое на встрече видно в «Домашке» с выбранной оценкой 4
    expect(hw.get_by_role("group", name="Оценка: 3 цели в Vision Map").get_by_role("button", name="4")).to_have_attribute("aria-pressed", "true")

    # 5б. Оценка прямо в «Домашке», без формы встречи: ✗ / 1–5, итог «домашки дня»
    new_item = sql(f"select i.id from homework_items i join homework_assignments a on a.id=i.assignment_id where i.student_id='{AYLIN}' and a.title='Прочитать 2 главы книги'")
    grp = hw.get_by_role("group", name="Оценка: Прочитать 2 главы книги")
    grp.get_by_role("button", name="5").click()
    expect(grp.get_by_role("button", name="5")).to_have_attribute("aria-pressed", "true")
    ok(sql(f"select mentor_mark || '|' || quality from homework_items where id='{new_item}'") == "done|5", "оценка 5 из «Домашки» сохранена")
    ok(sql(f"select meeting_id is not null from homework_items where id='{new_item}'") == "t", "оценка привязана к встрече (для баллов)")
    expect(hw.get_by_test_id("hw-day-summary").first).to_be_visible()
    day = hw.locator("div[aria-label^='Домашка к']").filter(has=page.get_by_role("group", name="Оценка: Прочитать 2 главы книги"))
    expect(day.get_by_test_id("hw-day-summary")).to_contain_text("итог 5/5")
    grp.get_by_role("button", name="✗").click()
    expect(grp.get_by_role("button", name="✗")).to_have_attribute("aria-pressed", "true")
    expect(day.get_by_test_id("hw-day-summary")).to_contain_text("сделано 0 из 1")
    expect(day.get_by_test_id("hw-day-summary")).to_contain_text("итог 0/5")
    grp.get_by_role("button", name="✗").click()  # повторный клик — снять оценку
    expect(grp.get_by_role("button", name="✗")).to_have_attribute("aria-pressed", "false")
    ok(sql(f"select coalesce(mentor_mark,'-') || '|' || carry_count from homework_items where id='{new_item}'") == "-|0", "оценка снята, переноса нет")
    page.screenshot(path=f"{SHOTS}/hw-inline-grading.png", full_page=True)

    # 6. Тимур: на встрече ✗ → перенос, «перенесено» и долг у ментора
    page.goto(f"{BASE}/admin/students/{TIMUR}?tab=meetings")
    page.get_by_role("navigation", name="Вкладки ученика").get_by_role("link", name="Встречи").click()
    page.get_by_role("button", name="+ Новая встреча").click()
    page.get_by_role("button", name="3 цели в Vision Map: не сделал").click()
    expect(page.get_by_label("Оценка домашки")).to_contain_text("Итог 0/5")
    page.get_by_label("Перенести до").fill("2030-05-10")
    page.get_by_role("button", name="Сохранить встречу").click()
    expect(page.get_by_text("Новая встреча", exact=True)).to_have_count(0, timeout=15000)
    ok(sql(f"select carry_count || '|' || due_date || '|' || mentor_mark from homework_items where id='{item_t}'") == "1|2030-05-10|not_done", "несделанное перенесено с новым сроком")
    page.get_by_role("navigation", name="Вкладки ученика").get_by_role("link", name="Обзор").click()
    hw = page.get_by_role("region", name="Домашка")
    expect(hw.get_by_text("перенесено", exact=True)).to_be_visible()
    # второй перенос — срочно в «Что не сделано»
    mid = sql(f"select id from meetings where student_id='{TIMUR}' order by created_at desc limit 1")
    sql(f"update homework_items set carry_count=2 where id='{item_t}'")
    page.reload()
    expect(page.get_by_text("Задание переносится уже 2 раза: 3 цели в Vision Map")).to_be_visible()
    page.goto(BASE + "/admin/homework")
    lst = page.get_by_role("list", name="Ученики")
    timur_row = lst.get_by_role("button", name=re.compile("Ахметов Тимур"))
    expect(timur_row).to_contain_text("1 открытое")
    expect(timur_row).to_contain_text("перенесено 1")
    ok(page.get_by_role("region", name="Домашка").count() == 0 and page.get_by_role("listitem", name="3 цели в Vision Map").count() == 0, "«Домашка» открывается списком учеников, без общего списка заданий")
    page.screenshot(path=f"{SHOTS}/hw-students.png", full_page=True)
    timur_row.click()
    one = page.get_by_role("region", name="Домашка")
    expect(one.get_by_role("listitem", name="3 цели в Vision Map")).to_be_visible()
    ok(one.get_by_role("listitem", name="Прочитать 2 главы книги").count() == 0, "у ученика — только его домашка")
    page.screenshot(path=f"{SHOTS}/hw-student-open.png", full_page=True)
    one.get_by_role("group", name="Оценка: 3 цели в Vision Map").get_by_role("button", name="5").click()
    expect(timur_row).to_contain_text("всё закрыто")
    ok(sql(f"select quality from homework_items where id='{item_t}'") == "5", "оценка со страницы «Домашка» сохранена, счётчик обновился")
    page.get_by_label("Фильтр по группе").select_option(label="1 гр")
    expect(lst.get_by_role("button", name=re.compile("Ахметов Тимур"))).to_have_count(0)
    expect(lst.get_by_role("button", name=re.compile("Дуйсенова Айлин"))).to_be_visible()
    page.set_viewport_size({"width": 390, "height": 844})
    lst.get_by_role("button", name=re.compile("Дуйсенова Айлин")).click()
    expect(page.get_by_role("button", name="← Все ученики")).to_be_visible()
    page.screenshot(path=f"{SHOTS}/hw-student-phone.png", full_page=True)
    page.set_viewport_size({"width": 1440, "height": 1000})
    page.get_by_role("tab", name="По заданиям").click()
    expect(page.get_by_role("listitem", name="Прочитать 2 главы книги")).to_be_visible()

    # меню «Ещё» закрывается нажатием мимо него и по Esc
    more = page.get_by_role("navigation", name="Разделы").locator("details")
    more.locator("summary").click()
    expect(more).to_have_attribute("open", "")
    page.get_by_role("heading", name="Задания ученикам").click()
    ok(more.get_attribute("open") is None, "«Ещё» закрывается нажатием в другом месте")
    more.locator("summary").click()
    page.keyboard.press("Escape")
    ok(more.get_attribute("open") is None, "«Ещё» закрывается по Esc")
    logout(page)

    # 7. Родитель: итог без ответов
    page.goto(f"{BASE}/parent/{ptoken}")
    phw = page.get_by_role("region", name="Домашка")
    expect(phw.get_by_text(re.compile("Всего заданий 2: принято на встрече 1.*Среднее качество: 4/5"))).to_be_visible()
    expect(phw.get_by_text("Прочитать 2 главы книги")).to_be_visible()
    ok(page.get_by_text(re.compile("Не поняла, нужны ли цели на лето")).count() == 0, "родитель не видит ответы и вопросы ученицы")

    ok(not errors, "без ошибок на страницах: " + "; ".join(errors[:3]))
    browser.close()

print(f"E2E домашка: {len(results)} проверок пройдено")
