"""E2E: фото и скрины к задачам: файл и вставка Ctrl+V при создании, просмотр, исполнитель добавляет и видит, посторонний — нет.
Плюс правила закрытого хранилища task-files (роль authenticated прямо в базе). После e2e_sat1–12."""
import struct
import zlib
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


def png(path: str, w: int, h: int):
    raw = b"".join(b"\x00" + bytes([40, 90 + y % 120, 160]) * w for y in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b""))


def uid(login_: str) -> str:
    return sql(f"select id from auth.users where email like '{login_}@%'")


def as_user(user: str, q: str) -> str:
    """Запрос с правами пользователя — как его видит хранилище Supabase"""
    claims = json.dumps({"sub": user, "role": "authenticated"})
    s = f"begin; set local role authenticated; set local request.jwt.claims = '{claims}'; {q}; rollback;"
    r = subprocess.run(["su", "postgres", "-c", "psql -q -d e2e -tA -v ON_ERROR_STOP=1"], input=s, capture_output=True, text=True)
    return "ERR " + r.stderr.strip()[:200] if r.returncode else r.stdout.strip()


png("/tmp/e2e-shot.png", 900, 500)
png("/tmp/e2e-big.png", 3200, 1800)
sql("delete from staff_tasks where title like 'E2E-PH%'")
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    errors: list[str] = []
    page = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="ru-RU").new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    login(page, "erlan.saparov", "Erlan-New-2026")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/tasks")
    page.get_by_role("button", name="+ Задача").click()
    page.get_by_label("Что сделать").fill("E2E-PH починить кнопку")
    page.get_by_label("Подробности").fill("Не нажимается на телефоне")
    page.get_by_label("Кто делает").select_option(label=sql(f"select full_name from staff_members where user_id='{uid('alibek')}'"))
    page.get_by_label("Прикрепить фото").set_input_files("/tmp/e2e-big.png")
    # вставка из буфера, как Ctrl+V со скриншотом
    page.evaluate("""async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; c.getContext('2d').fillRect(0,0,300,200);
      const b = await new Promise(r => c.toBlob(r, 'image/png')); const d = new DataTransfer(); d.items.add(new File([b], 'image.png', {type: 'image/png'}));
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', {clipboardData: d, bubbles: true, cancelable: true})); }""")
    expect(page.get_by_role("button", name=re.compile("Убрать фото"))).to_have_count(2)
    page.screenshot(path=E2E_DIR + "/shots/task-photo-new.png")
    page.get_by_role("button", name="Создать задачу").click()
    expect(page.get_by_text("Задача создана", exact=True)).to_be_visible(timeout=20000)
    T = sql("select id from staff_tasks where title='E2E-PH починить кнопку'")
    ok(sql(f"select count(*) from staff_task_files where task_id='{T}'") == "2", "задача с двумя фото: файл и вставка Ctrl+V")
    ok(sql(f"select path like '%.jpg' and size_bytes > 0 from staff_task_files where task_id='{T}' order by created_at limit 1") == "t", "большое фото уменьшено перед загрузкой")
    logout(page)

    login(page, "alibek", "Admin-1234")
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/lessons")
    page.goto(BASE + "/admin/tasks")
    card = page.get_by_role("article", name="Задача: E2E-PH починить кнопку")
    expect(card).to_contain_text("фото: 2")
    card.get_by_role("button", name=re.compile("E2E-PH")).click()
    photos = card.get_by_role("group", name="Фото к задаче")
    expect(photos.get_by_role("img")).to_have_count(2)
    page.wait_for_timeout(500)
    ok(photos.get_by_role("img").first.evaluate("e => e.naturalWidth") == 2000, "исполнитель видит фото, ширина не больше 2000")
    ok(photos.get_by_role("button", name=re.compile("Убрать")).count() == 0, "чужие фото исполнитель не убирает")
    photos.get_by_label("Прикрепить фото").set_input_files("/tmp/e2e-shot.png")
    expect(photos.get_by_role("img")).to_have_count(3)
    page.screenshot(path=E2E_DIR + "/shots/task-photo-card.png", full_page=True)
    # копирование: кнопка и выделение мышью
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    card.get_by_role("button", name="Копировать", exact=True).click()
    expect(card.get_by_role("button", name="Скопировано")).to_be_visible()
    ok(page.evaluate("navigator.clipboard.readText()") == "E2E-PH починить кнопку\n\nНе нажимается на телефоне", "«Копировать» — название и подробности")
    for name in ("E2E-PH починить кнопку", "Не нажимается на телефоне"):
        t = card.get_by_text(name, exact=True).first
        b = t.bounding_box()
        page.mouse.move(b["x"] + 1, b["y"] + b["height"] / 2)
        page.mouse.down()
        page.mouse.move(b["x"] + b["width"] - 2, b["y"] + b["height"] / 2, steps=8)
        page.mouse.up()
        got = page.evaluate("getSelection().toString()")
        ok(len(got) > 8 and got.strip() in name, f"текст выделяется мышью: «{got}»")
    expect(photos).to_be_visible()
    ok(True, "выделение не сворачивает карточку")
    page.mouse.click(5, 5)
    photos.get_by_role("button", name=re.compile("Открыть фото")).first.click()
    dlg = page.get_by_role("dialog", name="Просмотр фото")
    dlg.get_by_role("button", name="Следующее фото").click()
    page.wait_for_timeout(500)
    page.screenshot(path=E2E_DIR + "/shots/task-photo-view.png")
    dlg.get_by_role("button", name="Закрыть").click()
    expect(dlg).to_have_count(0)
    ok(True, "просмотр во весь экран, листание, закрыть")
    photos.get_by_role("button", name=re.compile("Убрать")).click()
    expect(photos.get_by_role("img")).to_have_count(2)
    ok(True, "своё фото можно убрать")

    # правила хранилищ (в Supabase эти права уже есть, в тестовой базе выдаём сами)
    sql("grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated")
    er, al, da, ti = uid("erlan.saparov"), uid("alibek"), uid("dana.erlanova"), uid("timur")
    P = sql(f"select path from staff_task_files where task_id='{T}' limit 1")
    sql(f"insert into storage.objects (bucket_id, name) values ('task-files', '{P}')")
    see = lambda u: as_user(u, f"select count(*) from storage.objects where bucket_id='task-files' and name='{P}'")
    ok([see(er), see(al), see(da), see(ti)] == ["1", "1", "0", "0"], f"файл видят автор и исполнитель; другой сотрудник и ученик — нет {[see(er), see(al), see(da), see(ti)]}")
    ins = lambda u, b, n: as_user(u, f"insert into storage.objects (bucket_id, name) values ('{b}', '{n}') returning 1")
    ok(ins(al, "task-files", f"{T}/x.png") == "1" and ins(da, "task-files", f"{T}/x.png").startswith("ERR"), "загрузить фото в чужую задачу нельзя")
    dele = lambda u: as_user(u, f"with d as (delete from storage.objects where bucket_id='task-files' and name='{P}' returning 1) select count(*) from d")
    ok([dele(er), dele(al), dele(da)] == ["1", "0", "0"], f"удалить файл может прикрепивший или автор {[dele(er), dele(al), dele(da)]}")
    sql("delete from storage.objects where bucket_id='task-files'")
    ok(not errors, f"без ошибок на страницах {errors[:2]}")
    browser.close()
sql("delete from staff_tasks where title like 'E2E-PH%'")
print(f"E2E фото к задачам: {len(results)} проверок пройдено")
