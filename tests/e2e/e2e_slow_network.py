"""E2E: плохая связь не выкидывает из аккаунта, возврат на вкладку не перезапрашивает профиль. После e2e_sat1."""
import os
import re
import time
from playwright.sync_api import sync_playwright, expect

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
BASE = "http://localhost:3000"


def ok(cond: bool, msg: str):
    print(("ok   " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        raise SystemExit(1)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1440, "height": 950}, locale="ru-RU").new_page()
    profile_calls: list[float] = []
    page.on("request", lambda r: profile_calls.append(time.time()) if "/rest/v1/profiles?select=id%2Crole" in r.url and r.method == "GET" else None)
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(re.compile(r"/admin"))
    page.goto(BASE + "/admin/notes")
    heading = page.get_by_role("heading", name="Мои заметки").first
    expect(heading).to_be_visible()
    page.wait_for_timeout(2500)

    # 1. Возврат на вкладку
    profile_calls.clear()
    for _ in range(3):
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        page.wait_for_timeout(700)
    ok(len(profile_calls) == 0, f"возврат на вкладку не перезапрашивает профиль ({len(profile_calls)})")

    # 2. Профиль отвечает 10 секунд
    def slow(route):
        time.sleep(10)
        route.continue_()

    page.route(re.compile(r"/rest/v1/profiles\?"), slow)
    page.reload()
    expect(heading).to_be_visible()
    page.wait_for_timeout(12000)
    ok("/admin/notes" in page.url and heading.is_visible(), "медленный ответ не выкидывает на вход")
    page.unroute(re.compile(r"/rest/v1/profiles\?"))

    # 3. Связь совсем пропала
    page.route(re.compile(r"/rest/v1/profiles\?"), lambda r: r.abort())
    page.reload()
    expect(heading).to_be_visible()
    page.wait_for_timeout(9000)
    ok("/admin/notes" in page.url and heading.is_visible(), "обрыв связи не выкидывает на вход")
    page.unroute(re.compile(r"/rest/v1/profiles\?"))

    # 4. Настоящий выход по-прежнему работает
    page.evaluate("document.cookie.split(';').forEach(c => document.cookie = c.split('=')[0].trim() + '=; max-age=0; path=/')")
    page.goto(BASE + "/admin/notes")
    page.wait_for_url(BASE + "/", timeout=15000)
    ok(page.get_by_placeholder("Введите пароль").is_visible(), "без сессии открывается вход")
    browser.close()
print("ГОТОВО")
