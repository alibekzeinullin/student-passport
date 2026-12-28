"""E2E: личные заметки ментора — пишет и видит только автор. После e2e_sat1."""
import json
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


def as_user(uid: str, q: str) -> str:
    """Запрос от имени пользователя — через те же правила базы, что и у сайта."""
    script = f"begin; set local role authenticated; set local request.jwt.claims = '{json.dumps({'sub': uid, 'role': 'authenticated'})}'; set local request.jwt.claim.sub = '{uid}'; {q}; commit;"
    r = subprocess.run(["su", "postgres", "-c", "psql -q -d e2e -tA"], input=script, capture_output=True, text=True)
    return (r.stdout + r.stderr).strip()


sql("delete from private_notes")
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU").new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile(r"/admin"))
    sid, last = sql("select id || '|' || last_name from students s where not is_demo and exists (select 1 from enrollments e where e.student_id = s.id and e.course_id = 'mentoring' and e.ends_on is null) limit 1").split("|")
    log0 = sql("select count(*) from activity_log")

    # 1. В карточке ученика
    page.goto(f"{BASE}/admin/students/{sid}")
    page.get_by_role("navigation", name="Вкладки ученика").get_by_role("link", name="Мои заметки").click()
    page.get_by_role("button", name="+ Заметка").click()
    page.get_by_label("Заметка", exact=True).last.fill("Мама просит больше практики устной речи.\nПапа за олимпиады.")
    page.get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("Мама просит больше практики")).to_be_visible()
    page.get_by_role("button", name="+ Заметка").click()
    page.get_by_label("Что это").select_option(label="Просьба")
    page.locator("#note-body").fill("Прислать список летних школ")
    page.get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("Прислать список летних школ")).to_be_visible()
    ok(sql(f"select count(*) from private_notes where student_id='{sid}'") == "2", "заметки сохраняются в карточке ученика")
    page.screenshot(path=E2E_DIR + "/shots/notes-student.png")
    ok(sql("select count(*) from activity_log") == log0, "в историю действий заметки не пишутся")

    # 2. Все заметки сразу
    page.get_by_role("navigation", name="Разделы").locator("summary").click()
    page.get_by_role("link", name="Мои заметки").first.click()
    expect(page.get_by_role("heading", name="Мои заметки")).to_be_visible()
    expect(page.get_by_role("link", name=re.compile(last)).first).to_be_visible()
    page.get_by_role("button", name="Не выполнено: 1").click()
    ok(page.get_by_text("Мама просит").count() == 0, "отдельно видны невыполненные просьбы")
    page.get_by_role("button", name="Все", exact=True).click()
    page.screenshot(path=E2E_DIR + "/shots/notes-all.png")
    page.get_by_role("checkbox", name="Выполнено").click()
    expect(page.get_by_role("button", name="Не выполнено: 1")).to_have_count(0)
    item = page.get_by_role("listitem").filter(has_text="Мама просит")
    item.get_by_role("button", name="Изменить").click()
    page.locator("#note-body").fill("Мама просит практику речи раз в неделю")
    page.get_by_role("button", name="Сохранить").click()
    expect(page.get_by_text("раз в неделю")).to_be_visible()
    page.get_by_role("listitem").filter(has_text="Прислать список").get_by_role("button", name="Удалить").click()
    expect(page.get_by_text("Прислать список")).to_have_count(0)
    ok(sql("select count(*) from private_notes") == "1", "заметку можно изменить и удалить")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="+ Заметка").click()
    page.screenshot(path=E2E_DIR + "/shots/notes-phone.png", full_page=True)
    ok(page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"), "на телефоне ничего не вылезает")

    # 3. Чужим не видно: родитель, ученик, другой ментор
    token = sql(f"select parent_access_token from students where id='{sid}'")
    guest = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU").new_page()
    guest.goto(f"{BASE}/parent/{token}?tab=notes")
    expect(guest.get_by_role("navigation", name="Вкладки ученика")).to_be_visible()
    guest.wait_for_timeout(1000)
    ok(guest.get_by_text("Мои заметки").count() == 0 and "Мама просит" not in guest.locator("body").inner_text(), "у родителя вкладки нет")
    author = sql("select author_id from private_notes limit 1")
    ok(as_user(author, "select count(*) from private_notes") == "1", "автор видит свою заметку")
    stud = sql("select id from profiles where role = 'student' limit 1")
    ok(as_user(stud, "select count(*) from private_notes") == "0", "ученик через базу не получает")
    # другой ментор: временно делаем ментором ученика и возвращаем
    sql(f"update profiles set role='admin' where id='{stud}'")
    other = as_user(stud, "select count(*) from private_notes")
    forged = as_user(stud, f"insert into private_notes (author_id, body) values ('{author}', 'подделка')")
    sql(f"update private_notes set done = done")
    changed = as_user(stud, "with u as (update private_notes set body='x' returning 1) select count(*) from u")
    sql(f"update profiles set role='student' where id='{stud}'")
    ok(other == "0" and changed == "0" and "row-level security" in forged, "другой ментор не видит, не меняет и не пишет от чужого имени")
    ok("permission denied" in subprocess.run(["su", "postgres", "-c", "psql -d e2e -tA"], input="set role anon; select count(*) from private_notes;", capture_output=True, text=True).stderr, "без входа доступа нет")
    ok(not errors, "без ошибок на страницах" + (f": {errors[:2]}" if errors else ""))
    browser.close()
print(f"\nE2E заметки: {len(results)} проверок пройдено")
