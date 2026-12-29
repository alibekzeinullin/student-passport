"""E2E: задачи команды (канбан) — создать, назначить, «Мои», перенести в In progress, права на удаление, ученик не видит. После e2e_sat1–12."""
import json
import os
import re
import subprocess
import urllib.parse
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


def send(method: str, path: str, body: dict | None, token: str) -> int:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    h = {"apikey": anon(), "authorization": "Bearer " + token, "content-type": "application/json"}
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None, headers=h, method=method)
    try:
        return urllib.request.urlopen(req, context=ctx).status
    except urllib.error.HTTPError as e:
        return e.code


def login(page, name: str, pw: str):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill(name)
    page.get_by_placeholder("Введите пароль").fill(pw)
    page.get_by_role("button", name="Войти").click()




def get(path: str, token: str) -> tuple[int, str]:
    import ssl
    ctx = ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")
    req = urllib.request.Request(API + path, headers={"apikey": anon(), "authorization": "Bearer " + token}, method="GET")
    try:
        r = urllib.request.urlopen(req, context=ctx)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def section(page, name: str, item: str):
    """Как человек: переключатель раздела, потом пункт меню."""
    page.get_by_role("tablist", name="Направление").get_by_role("tab", name=name).click()
    page.wait_for_url(re.compile(r"/admin/home" if name == "SAT" else r"/admin$"))
    link = page.get_by_role("navigation", name="Разделы").get_by_role("link", name=item, exact=True)
    if not link.is_visible():
        page.get_by_role("navigation", name="Разделы").locator("summary").click()
    link.first.click()


T = "E2E задача " + str(__import__("time").time_ns() % 100000)
sql("delete from staff_tasks where title like 'E2E%'")
sql("delete from task_boards where name like 'E2E%'")
ER = sql("select user_id from staff_members where full_name = 'Ерлан Сапаров'")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())

    # 1. Руководитель ставит задачу учителю
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    section(page, "SAT", "Задачи")
    expect(page.get_by_role("heading", name="Задачи SAT")).to_be_visible()
    page.get_by_role("button", name="+ Задача").click()
    page.get_by_label("Что сделать").fill(T)
    page.get_by_label("Подробности").fill("Проверить вкладку Partial")
    page.get_by_label("Кто делает").select_option(ER)
    page.get_by_label("Доска", exact=True).select_option(label="Сайт")
    page.get_by_label("Важность").select_option("urgent")
    page.get_by_role("button", name="Создать задачу").click()
    expect(page.get_by_text("Задача создана")).to_be_visible()
    todo = page.get_by_role("region", name="To do")
    card = todo.get_by_role("article", name=f"Задача: {T}")
    expect(card).to_be_visible()
    expect(card.get_by_text("срочно")).to_be_visible()
    expect(card.get_by_label("Задал: Алибек Зейнуллин")).to_be_visible()
    expect(card.get_by_label("Делает: Ерлан Сапаров")).to_be_visible()
    ok(sql(f"select status||'|'||priority||'|'||(created_by is not null) from staff_tasks where title='{T}'") == "todo|urgent|true", "задача в To do: срочно, видно кто задал и кому")
    page.screenshot(path=E2E_DIR + "/shots/tasks-board.png", full_page=True)
    page.get_by_role("button", name="Выйти").click()

    # 2. Учитель видит её в «Мои», берёт в работу, удалить не может
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    expect(page.get_by_role("link", name="Задачи")).to_be_visible()
    # задача видна на первой странице, без захода на доску
    home = page.get_by_role("region", name="Мои задачи")
    expect(home.get_by_text(T)).to_be_visible()
    page.screenshot(path=E2E_DIR + "/shots/tasks-home.png", full_page=True)
    ok(True, "«Мои задачи» на первой странице учителя")

    # чужую задачу (не я задал, не я делаю) не изменить и не удалить — ни на сайте, ни запросом в обход сайта
    sql(f"insert into staff_tasks (title, priority, created_by, assignee) select 'E2E чужая', 'urgent', user_id, user_id from staff_members where full_name = 'Алибек Зейнуллин'")
    tok = json.loads(call("/auth/v1/token?grant_type=password", {"email": sql(f"select email from auth.users where id='{ER}'"), "password": "Erlan-New-2026"})[1])["access_token"]
    send("PATCH", "/rest/v1/staff_tasks?title=eq." + urllib.parse.quote("E2E чужая"), {"status": "done"}, tok)
    send("DELETE", "/rest/v1/staff_tasks?title=eq." + urllib.parse.quote("E2E чужая"), None, tok)
    ok(sql("select status from staff_tasks where title='E2E чужая'") == "todo", "чужую задачу запросом не изменить и не удалить")
    code = send("PATCH", "/rest/v1/staff_tasks?title=eq." + urllib.parse.quote(T), {"title": "E2E взлом"}, tok)
    ok(code >= 400 and sql(f"select count(*) from staff_tasks where title='{T}'") == "1", "исполнитель не может переписать текст задачи")
    page.get_by_role("link", name="Задачи").click()
    boards = page.get_by_role("group", name="Доски").get_by_role("button")
    expect(boards.nth(0)).to_have_text(re.compile("^Мои задачи"))
    expect(boards.nth(0)).to_have_attribute("aria-pressed", "true")
    expect(page.get_by_role("article", name=f"Задача: {T}")).to_be_visible()
    ok(page.get_by_role("article", name="Задача: E2E чужая").count() == 0, "первой открыта вкладка «Мои задачи», чужих там нет")
    page.get_by_role("button", name=re.compile("^Все задачи")).click()
    first = page.get_by_role("region", name="To do").get_by_role("article").first
    expect(first.get_by_text("моя", exact=True)).to_be_visible()
    ok(True, "мои задачи стоят первыми")
    # личное: чужую задачу не видит ни учитель, ни руководитель — ни на сайте, ни запросом; без исполнителя — видят все
    ok(page.get_by_role("article", name="Задача: E2E чужая").count() == 0, "чужой задачи нет и во «Все задачи»")
    sql(f"insert into staff_tasks (title, created_by, assignee) select 'E2E личная', user_id, user_id from staff_members where full_name = 'Ерлан Сапаров'")
    sql("insert into staff_tasks (title, created_by) select 'E2E ничья', user_id from staff_members where full_name = 'Алибек Зейнуллин'")
    head = json.loads(call("/auth/v1/token?grant_type=password", {"email": sql("select email from auth.users u join staff_members m on m.user_id = u.id where full_name = 'Алибек Зейнуллин'"), "password": "Admin-1234"})[1])["access_token"]
    seen_t, seen_h = (get("/rest/v1/staff_tasks?select=title", x)[1] for x in (tok, head))
    ok("E2E чужая" not in seen_t and T in seen_t and "E2E личная" in seen_t and "E2E ничья" in seen_t, "через API учитель получает только свои и ничьи")
    ok("E2E личная" not in seen_h and "E2E чужая" in seen_h and T in seen_h, "руководитель тоже не видит чужих личных задач")

    # учитель создаёт свою доску
    page.get_by_role("button", name="+ Новая доска").click()
    page.get_by_label("Название доски").fill("E2E доска")
    page.get_by_role("button", name="Создать доску").click()
    expect(page.get_by_text("Доска «E2E доска» создана")).to_be_visible()
    expect(page.get_by_role("article")).to_have_count(0)
    ok(True, "учитель создал доску, она пустая")
    page.screenshot(path=E2E_DIR + "/shots/tasks-new-board.png", full_page=True)
    page.get_by_role("button", name="Удалить доску").click()
    expect(page.get_by_text("Доска удалена")).to_be_visible()
    page.get_by_role("group", name="Доски").get_by_role("button", name=re.compile("^Сайт")).click()
    ok(page.get_by_role("button", name="Переименовать доску").count() == 0, "чужую доску учитель не меняет")
    page.get_by_role("button", name=re.compile("^Мои")).click()
    card = page.get_by_role("article", name=f"Задача: {T}")
    expect(card).to_be_visible()
    card.get_by_role("button", name="В «In progress»").click()
    expect(page.get_by_role("region", name="In progress").get_by_role("article", name=f"Задача: {T}")).to_be_visible()
    page.wait_for_timeout(800)
    ok(sql(f"select status from staff_tasks where title='{T}'") == "doing", "учитель перенёс задачу в In progress")
    page.get_by_role("region", name="In progress").get_by_role("article", name=f"Задача: {T}").get_by_role("button", name=re.compile(T)).click()
    ok(page.get_by_role("button", name="удалить задачу").count() == 0, "удалить чужую задачу учитель не может (кнопки нет)")
    page.get_by_role("region", name="In progress").get_by_role("article", name=f"Задача: {T}").get_by_role("button", name="В «Done»").click()
    page.wait_for_timeout(800)
    ok(sql(f"select status||'|'||(done_at is not null) from staff_tasks where title='{T}'") == "done|true", "Done — дата выполнения ставится сама")
    page.get_by_role("button", name="Выйти").click()

    # 3. Ученик задачи не видит
    tt = json.loads(call("/auth/v1/token?grant_type=password", {"email": "timur@students.todayscholars.local", "password": "Stud-1234"})[1]).get("access_token")
    code, body = get("/rest/v1/staff_tasks?select=title", tt)
    ok(code == 200 and T not in body, "ученик задачи команды не видит")

    # 4. Руководитель следит, кто что сделал, и удаляет
    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    sql(f"insert into staff_tasks (title, created_by, assignee, due_on) select 'E2E просрочена', user_id, '{ER}', current_date - 2 from staff_members where full_name = 'Алибек Зейнуллин'")
    section(page, "SAT", "Задачи")
    page.get_by_role("button", name=re.compile("^Я задал")).click()
    who = page.get_by_role("group", name="Кому задал").get_by_role("button", name=re.compile("Ерлан Сапаров"))
    expect(who).to_contain_text("сделано 1 из 2")
    expect(who).to_contain_text("осталось 1 · просрочено 1")
    expect(page.get_by_role("article", name="Задача: E2E ничья")).to_be_visible()
    who.click()
    ok(page.get_by_role("article", name="Задача: E2E ничья").count() == 0 and page.get_by_role("article", name=f"Задача: {T}").count() == 1, "«Я задал»: сводка по человеку и только его задачи")
    ok(page.get_by_role("article", name="Задача: E2E чужая").count() == 0, "заданное самому себе туда не попадает")
    page.screenshot(path=E2E_DIR + "/shots/tasks-set.png", full_page=True)
    page.get_by_role("button", name=re.compile("^Все задачи")).click()
    page.get_by_role("article", name=f"Задача: {T}").get_by_role("button", name=re.compile(T)).click()
    page.get_by_role("button", name="удалить задачу").click()
    expect(page.get_by_text("Задача удалена")).to_be_visible()
    ok(sql(f"select count(*) from staff_tasks where title='{T}'") == "0", "руководитель удалил задачу")

    # 5. Доски менторства отдельно: SAT их не видит, и наоборот; задачу можно перенести
    sql("insert into staff_tasks (title, board_id) select 'E2E про SAT', id from task_boards where name = 'Сайт'")
    section(page, "Менторство", "Задачи")
    expect(page.get_by_role("heading", name="Задачи менторства")).to_be_visible()
    names = page.get_by_role("group", name="Доски").get_by_role("button")
    expect(names.filter(has_text="Менторство")).to_be_visible()
    ok(names.filter(has_text="Сайт").count() == 0, "в менторстве своя доска, досок SAT нет")
    page.get_by_role("button", name=re.compile("^Все задачи")).click()
    page.get_by_role("button", name="+ Задача").click()
    who = page.get_by_label("Кто делает").locator("option").all_inner_texts()
    ok("Алибек Зейнуллин" in who and "Ерлан Сапаров" not in who, f"в менторской задаче нет учителей SAT: {who}")
    page.get_by_label("Что сделать").fill("E2E менторская")
    page.get_by_role("button", name="Создать задачу").click()
    expect(page.get_by_role("article", name="Задача: E2E менторская")).to_be_visible()
    ok(page.get_by_text("E2E про SAT").count() == 0, "среди менторских нет задач SAT")
    page.screenshot(path=E2E_DIR + "/shots/tasks-mentoring.png")
    code, body = get("/rest/v1/staff_tasks?select=title", tok)
    code2, body2 = get("/rest/v1/task_boards?select=name", tok)
    ok("E2E про SAT" in body and "E2E менторская" not in body and "Сайт" in body2 and "Менторство" not in body2, "учитель SAT не получает менторские задачи и доски и через API")
    mb = sql("select id from task_boards where section = 'mentoring'")
    c1, _ = call("/rest/v1/staff_tasks", {"title": "E2E чужая 2", "board_id": mb}, tok)
    c2, _ = call("/rest/v1/task_boards", {"name": "E2E чужая доска", "section": "mentoring"}, tok)
    ok(c1 >= 400 and c2 >= 400, f"учитель SAT не создаёт задачи и доски в менторстве ({c1}, {c2})")
    section(page, "SAT", "Задачи")
    expect(page.get_by_role("heading", name="Задачи SAT")).to_be_visible()
    page.get_by_role("button", name=re.compile("^Все задачи")).click()
    card = page.get_by_role("article", name="Задача: E2E про SAT")
    expect(card).to_be_visible()
    ok(page.get_by_text("E2E менторская").count() == 0, "среди задач SAT нет менторских")
    card.get_by_role("button", name=re.compile("E2E про SAT")).click()
    card.get_by_label("Доска").select_option(label="Менторство")
    card.get_by_role("button", name="Сохранить", exact=True).click()
    expect(page.get_by_text("Задача сохранена")).to_be_visible()
    expect(card).to_have_count(0)
    ok(sql("select b.section from staff_tasks t join task_boards b on b.id = t.board_id where t.title='E2E про SAT'") == "mentoring", "руководитель перенёс задачу в менторство")

    # 6. Аккаунты: в менторстве — свои, в SAT — свои, на двух курсах — в обоих
    section(page, "Менторство", "Аккаунты")
    expect(page.get_by_role("heading", name="Входы учеников менторства")).to_be_visible()
    expect(page.get_by_text("Дуйсенова Айлин")).to_be_visible()
    ok(page.get_by_text("Сатова Дария").count() == 0 and page.get_by_text("Ахметов Тимур").count() == 1, "в менторских аккаунтах нет учеников только SAT")
    page.screenshot(path=E2E_DIR + "/shots/accounts-mentoring.png")
    section(page, "SAT", "Аккаунты")
    expect(page.get_by_role("heading", name="Входы учеников SAT")).to_be_visible()
    expect(page.get_by_text("Сатова Дария")).to_be_visible()
    ok(page.get_by_text("Дуйсенова Айлин").count() == 0 and page.get_by_text("Ахметов Тимур").count() == 1, "в аккаунтах SAT нет менторских учеников")

    # 7. Все задачи SAT видит только отмеченный сотрудник; менять чужое он не может; менторские задачи флаг не открывает
    uid = lambda n: sql(f"select id from auth.users where email like '{n}@%'")
    er, al = uid("erlan.saparov"), uid("alibek")
    sql(f"insert into staff_tasks (board_id, title, created_by, assignee) select id, 'E2E личная учителя', '{er}', '{er}' from task_boards where section='sat' order by created_at limit 1")
    ta = head
    seen = lambda: "E2E личная учителя" in get("/rest/v1/staff_tasks?select=title", ta)[1]
    ok(not seen(), "без отметки руководитель чужую задачу не видит")
    sql(f"update staff_members set sees_all_tasks = true where user_id = '{al}'")
    ok(seen(), "с отметкой видит все задачи SAT")
    page.goto(BASE + "/admin/home")
    page.goto(BASE + "/admin/tasks")
    expect(page.get_by_text("Вам видны все задачи SAT", exact=False)).to_be_visible()
    page.get_by_role("button", name=re.compile("^Все задачи")).click()
    expect(page.get_by_role("article", name="Задача: E2E личная учителя")).to_be_visible()
    sql(f"update staff_members set sees_all_tasks = false where user_id = '{al}'")
    sql("delete from staff_tasks where title like 'E2E%'")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()

print(f"\nE2E задачи команды: {len(results)} проверок пройдено")
