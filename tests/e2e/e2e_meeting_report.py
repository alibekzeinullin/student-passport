"""E2E: короткий отчёт после индивидуальной встречи — черновик ментору в Telegram, кнопки, отправка в группу ученика.
Можно сразу после reset.sh или в конце цепочки. Сам запускает fake-telegram.mjs (:3999) и fake-anthropic.mjs (:3998);
next запущен с TELEGRAM_BOT_TOKEN=123:TESTTOKEN, TELEGRAM_API_BASE, ANTHROPIC_API_KEY=test-key, ANTHROPIC_API_BASE."""
import json
import os
import re
import ssl
import subprocess
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
if "ANON" not in os.environ:
    os.environ["ANON"] = next(l.split("=", 1)[1].strip() for l in open(os.path.dirname(os.path.abspath(__file__)) + "/keys.env") if l.startswith("ANON="))
E2E_DIR = os.environ.get("E2E_DIR", os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:3000"
TG_LOG = E2E_DIR + "/fake-telegram.log"
AI_LOG = E2E_DIR + "/fake-anthropic.log"
SECRET = __import__("hashlib").sha256(b"webhook:123:TESTTOKEN").hexdigest()[:48]
MENTOR_CHAT = 777
GROUP_CHAT = -100500


def sql(q: str) -> str:
    out = subprocess.run(["su", "postgres", "-c", f'psql -d e2e -tAc "{q}"'], capture_output=True, text=True).stdout.strip()
    return out.splitlines()[0] if out else ""


def ok(cond: bool, msg: str):
    print(("ok   " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        raise SystemExit(1)


def lines(path: str) -> list[dict]:
    if not os.path.exists(path):
        return []
    return [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]


def tg(method: str) -> list[dict]:
    return [r["data"] for r in lines(TG_LOG) if r["method"] == method]


def hook(body: dict) -> int:
    req = urllib.request.Request(
        BASE + "/api/telegram/webhook",
        data=json.dumps(body).encode(),
        headers={"content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET},
        method="POST",
    )
    try:
        return urllib.request.urlopen(req).status
    except urllib.error.HTTPError as e:
        return e.code


def press(data: str, message_id: int) -> int:
    return hook({"callback_query": {"id": "cb1", "data": data, "message": {"message_id": message_id, "chat": {"id": MENTOR_CHAT, "type": "private"}}}})


def last_draft() -> dict:
    drafts = [d for d in tg("sendMessage") if d["chat_id"] == MENTOR_CHAT and d["text"].startswith("Черновик отчёта")]
    return drafts[-1] if drafts else {}


def post_api(meeting_id: str, action: str) -> int:
    # повторная отправка тем же запросом, что и сайт (токен ментора берём из браузера)
    req = urllib.request.Request(
        BASE + "/api/admin/meeting-report",
        data=json.dumps({"meetingId": meeting_id, "action": action}).encode(),
        headers={"content-type": "application/json", "authorization": f"Bearer {TOKEN[0]}"},
        method="POST",
    )
    try:
        return urllib.request.urlopen(req).status
    except urllib.error.HTTPError as e:
        return e.code


TOKEN = [""]


def login(page: Page):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(BASE + "/admin")
    if not TOKEN[0]:
        req = urllib.request.Request(
            "https://e2e.supabase.co/auth/v1/token?grant_type=password",
            data=json.dumps({"email": "alibek@students.todayscholars.local", "password": "Admin-1234"}).encode(),
            headers={"apikey": os.environ["ANON"], "content-type": "application/json"},
        )
        TOKEN[0] = json.loads(urllib.request.urlopen(req, context=ssl.create_default_context(cafile=E2E_DIR + "/cert.pem")).read())["access_token"]


def new_meeting(page: Page, student: str, summary: str, plan: str = ""):
    page.goto(f"{BASE}/admin/students/{student}?tab=meetings")
    page.get_by_role("button", name="+ Новая встреча").click()
    if plan:
        page.get_by_label("План встречи").fill(plan)
    page.get_by_label("Что обсудили").fill(summary)
    page.get_by_label("Новое задание 1").fill("Черновик эссе, 250 слов")
    expect(page.get_by_label(re.compile("Подготовить отчёт родителям"))).to_be_checked()
    page.get_by_role("button", name="Сохранить встречу").click()
    expect(page.get_by_text("Новая встреча", exact=True)).to_have_count(0, timeout=40000)
    return sql(f"select id from meetings where student_id='{student}' order by created_at desc limit 1")


for name in ("fake-telegram.mjs", "fake-anthropic.mjs"):
    subprocess.run(["pkill", "-f", name])
for path in (TG_LOG, AI_LOG):
    if os.path.exists(path):
        os.remove(path)
subprocess.Popen(["node", E2E_DIR + "/fake-telegram.mjs"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
subprocess.Popen(["node", E2E_DIR + "/fake-anthropic.mjs"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)

AYLIN = sql("select id from students where first_name='Айлин'")
TIMUR = sql("select id from students where first_name='Тимур'")
ADMIN = sql("select id from profiles where role='admin' order by created_at limit 1")
sql("delete from meeting_reports")
sql("delete from mentor_telegram")
sql(f"delete from student_telegram where chat_id={GROUP_CHAT}")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--ignore-certificate-errors", "--no-proxy-server"])
    page = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ru-RU").new_page()
    login(page)
    sql(f"insert into student_telegram (student_id, chat_id, chat_title, linked_at) values ('{AYLIN}', {GROUP_CHAT}, 'Айлин + родители', now()) on conflict (student_id) do update set chat_id={GROUP_CHAT}, chat_title='Айлин + родители', linked_at=now()")

    # 1. Личный Telegram ментора НЕ подключён — черновик всё равно готов и виден в карточке
    m1 = new_meeting(page, AYLIN, "эссе про робототехнику, CUHK vs Duke Kunshan", plan="СЕКРЕТНЫЙ ПЛАН")
    ai = lines(AI_LOG)
    ok(len(ai) == 1 and ai[-1]["key"] == "test-key", "сервер вызвал ИИ с ключом")
    sent_to_ai = json.dumps(ai[-1]["body"], ensure_ascii=False)
    ok("робототехнику" in sent_to_ai, "ИИ получил заметки «что обсудили»")
    ok("СЕКРЕТНЫЙ ПЛАН" not in sent_to_ai, "план встречи в ИИ не уходит")
    ok(not tg("sendMessage"), "в Telegram пока ничего не ушло — ни ментору, ни родителям")
    card = page.get_by_test_id("meeting-report-status")
    expect(card).to_be_visible(timeout=15000)
    draft = card.get_by_label("Текст отчёта родителям")
    expect(draft).to_have_value(re.compile("ИИ-вступление №1"))
    ok("**" not in draft.input_value(), "черновик ИИ без markdown")
    ok(re.search(r"[1-9]️⃣ Черновик эссе, 250 слов", draft.input_value()) is not None, "домашка — из базы, нумерованным списком")
    expect(card).to_contain_text("Уйдёт в Telegram-группу «Айлин + родители»")
    page.screenshot(path=f"{E2E_DIR}/shots/meeting-report-draft.png", full_page=True)

    # 2. «Переписать» — ИИ ещё раз
    card.get_by_role("button", name="🔄 Переписать").click()
    expect(draft).to_have_value(re.compile("ИИ-вступление №2"))
    ok(True, "«Переписать» — новый вариант ИИ")

    # 3. Правлю текст и отправляю — в группу уходит ровно мой текст
    draft.fill("Салем! Мой исправленный отчёт для Айлин 💡")
    card.get_by_role("button", name="✅ Отправить в группу").click()
    expect(card).to_contain_text("Отчёт отправлен родителям")
    to_group = [x for x in tg("sendMessage") if x["chat_id"] == GROUP_CHAT]
    ok(len(to_group) == 1 and to_group[0]["text"] == "Салем! Мой исправленный отчёт для Айлин 💡", "в группу ушёл исправленный текст")
    ok(sql(f"select status || '|' || source from meeting_reports where meeting_id='{m1}'") == "sent|mentor", "статус «отправлено», источник — ментор")
    ok(post_api(m1, "send") == 200 and len([x for x in tg("sendMessage") if x["chat_id"] == GROUP_CHAT]) == 1, "повторная отправка не дублирует")

    # 4. ИИ не ответил → шаблон с пометкой; «Не отправлять»
    m2 = new_meeting(page, AYLIN, "СЛОМАЙСЯ тест")
    card = page.get_by_test_id("meeting-report-status")
    expect(card).to_contain_text("ИИ не ответил")
    expect(card.get_by_label("Текст отчёта родителям")).to_have_value(re.compile("Салем! Индивидуальная встреча · Айлин"))
    ok(sql(f"select source from meeting_reports where meeting_id='{m2}'") == "template", "без ИИ — шаблон")
    card.get_by_role("button", name="Не отправлять").click()
    expect(card).to_contain_text("Отчёт решили не отправлять")
    ok(sql(f"select status from meeting_reports where meeting_id='{m2}'") == "skipped", "«Не отправлять» — пропущено")

    # 5. У ученика нет группы — предупреждение, кнопки «Отправить» нет
    sql(f"delete from student_telegram where student_id='{TIMUR}'")
    new_meeting(page, TIMUR, "план на четверть")
    card = page.get_by_test_id("meeting-report-status")
    expect(card).to_contain_text("Группа ученика не подключена к боту")
    expect(card.get_by_role("button", name="✅ Отправить в группу")).to_have_count(0)
    ok(True, "без группы — предупреждение, отправить нельзя")

    # 6. Личный чат ментора подключён (по желанию) — черновик дублируется туда с кнопками
    sql(f"insert into mentor_telegram (user_id, chat_id, linked_at) values ('{ADMIN}', {MENTOR_CHAT}, now())")
    m3 = new_meeting(page, AYLIN, "обсудили олимпиаду")
    d = last_draft()
    ok(bool(d) and "«Айлин + родители»" in d["text"], "черновик пришёл и в личный чат")
    buttons = [b["callback_data"] for row in d["reply_markup"]["inline_keyboard"] for b in row]
    ok(buttons == [f"mrs:{m3}", f"mre:{m3}", f"mrr:{m3}", f"mrx:{m3}"], "кнопки в Telegram: Отправить, Изменить, Переписать, Не отправлять")
    msg1 = int(sql(f"select mentor_message_id from meeting_reports where meeting_id='{m3}'"))
    press(f"mre:{m3}", msg1)
    hook({"message": {"message_id": 9001, "chat": {"id": MENTOR_CHAT, "type": "private"}, "text": "Салем! Текст из Telegram"}})
    msg2 = int(sql(f"select mentor_message_id from meeting_reports where meeting_id='{m3}'"))
    ok(msg2 != msg1 and sql(f"select draft from meeting_reports where meeting_id='{m3}'") == "Салем! Текст из Telegram", "«Изменить» в Telegram заменил черновик")
    press(f"mrs:{m3}", msg1)
    ok(sql(f"select status from meeting_reports where meeting_id='{m3}'") == "draft", "кнопка со старого черновика не отправляет")
    ok(hook({"callback_query": {"id": "x", "data": f"mrs:{m3}", "message": {"message_id": msg2, "chat": {"id": 1234, "type": "private"}}}}) == 200
       and sql(f"select status from meeting_reports where meeting_id='{m3}'") == "draft", "кнопка из чужого чата не отправляет")
    press(f"mrs:{m3}", msg2)
    ok([x["text"] for x in tg("sendMessage") if x["chat_id"] == GROUP_CHAT][-1] == "Салем! Текст из Telegram", "из Telegram ушло в группу")
    ok(sql(f"select status from meeting_reports where meeting_id='{m3}'") == "sent", "статус общий: отправлено")
    page.reload()
    page.get_by_role("button", name=re.compile("Показать все встречи")).click()
    page.get_by_role("button", name=re.compile("Индивидуальная")).first.click()
    ok(True, "страница открывается после отправки из Telegram")

    # 7. Ученик не видит таблицу отчётов
    ok(sql("select count(*) from pg_policies where tablename='meeting_reports' and qual like '%is_admin%'") == "1", "читать отчёты может только ментор (RLS)")
    browser.close()

# убрать за собой: подключения Telegram нужны «чистыми» следующим тестам (e2e_reports, e2e_reminders)
sql("delete from mentor_telegram")
sql(f"delete from student_telegram where chat_id={GROUP_CHAT}")
print("ALL OK")
