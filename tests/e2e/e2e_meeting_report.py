"""E2E: короткий отчёт после индивидуальной встречи — черновик ментору в Telegram, кнопки, отправка в группу ученика.
Можно сразу после reset.sh или в конце цепочки. Сам запускает fake-telegram.mjs (:3999) и fake-anthropic.mjs (:3998);
next запущен с TELEGRAM_BOT_TOKEN=123:TESTTOKEN, TELEGRAM_API_BASE, ANTHROPIC_API_KEY=test-key, ANTHROPIC_API_BASE."""
import json
import os
import re
import subprocess
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect, Page

os.environ["no_proxy"] = os.environ["NO_PROXY"] = "localhost,127.0.0.1,e2e.supabase.co"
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


def login(page: Page):
    page.goto(BASE + "/")
    page.get_by_placeholder("aylin.duysenova или you@email.com").fill("alibek")
    page.get_by_placeholder("Введите пароль").fill("Admin-1234")
    page.get_by_role("button", name="Войти").click()
    page.wait_for_url(BASE + "/admin")


def new_meeting(page: Page, student: str, summary: str, plan: str = ""):
    page.goto(f"{BASE}/admin/students/{student}")
    page.get_by_role("button", name="+ Новая встреча").click()
    if plan:
        page.get_by_label("План встречи").fill(plan)
    page.get_by_label("Что обсудили").fill(summary)
    page.get_by_label("Новое задание 1").fill("Черновик эссе, 250 слов")
    expect(page.get_by_label("Отчёт родителям: прислать мне черновик в Telegram после сохранения")).to_be_checked()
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

    # 1. Ментор не подключил Telegram — встреча сохраняется, в карточке подсказка
    m0 = new_meeting(page, AYLIN, "Обсудили тему эссе")
    ok(sql(f"select status from meeting_reports where meeting_id='{m0}'") == "draft", "черновик записан и без Telegram")
    ok("Подключите Telegram" in sql(f"select error from meeting_reports where meeting_id='{m0}'"), "ошибка: подключите Telegram")
    ok(not last_draft(), "в Telegram ничего не ушло")
    page.get_by_role("button", name="+ Новая встреча").wait_for()

    # Подключаем личный чат ментора и группу Айлин
    sql(f"insert into mentor_telegram (user_id, chat_id, linked_at) values ('{ADMIN}', {MENTOR_CHAT}, now())")
    sql(f"insert into student_telegram (student_id, chat_id, chat_title, linked_at) values ('{AYLIN}', {GROUP_CHAT}, 'Айлин + родители', now()) on conflict (student_id) do update set chat_id={GROUP_CHAT}, chat_title='Айлин + родители', linked_at=now()")

    # 2. Новая встреча → ИИ пишет вступление, домашка из базы, черновик ментору с кнопками
    m1 = new_meeting(page, AYLIN, "эссе про робототехнику, CUHK vs Duke Kunshan", plan="СЕКРЕТНЫЙ ПЛАН")
    ai = lines(AI_LOG)
    ok(len(ai) == 1 and ai[-1]["key"] == "test-key", "сервер вызвал ИИ с ключом")
    sent_to_ai = json.dumps(ai[-1]["body"], ensure_ascii=False)
    ok("робототехнику" in sent_to_ai, "ИИ получил заметки «что обсудили»")
    ok("СЕКРЕТНЫЙ ПЛАН" not in sent_to_ai, "план встречи в ИИ не уходит")
    d = last_draft()
    ok(bool(d), "черновик пришёл ментору в личный чат")
    ok("ИИ-вступление №1" in d["text"] and "**" not in d["text"], "в черновике текст ИИ (без markdown)")
    ok(re.search(r"[1-9]️⃣ Черновик эссе, 250 слов", d["text"]) is not None, "домашка — из базы, нумерованным списком")
    ok("«Айлин + родители»" in d["text"], "видно, в какую группу уйдёт")
    buttons = [b["callback_data"] for row in d["reply_markup"]["inline_keyboard"] for b in row]
    ok(buttons == [f"mrs:{m1}", f"mre:{m1}", f"mrr:{m1}", f"mrx:{m1}"], "кнопки: Отправить, Изменить, Переписать, Не отправлять")
    ok(not [x for x in tg("sendMessage") if x["chat_id"] == GROUP_CHAT], "в группу ученика без одобрения ничего не ушло")
    msg1 = int(sql(f"select mentor_message_id from meeting_reports where meeting_id='{m1}'"))

    # 3. «Переписать» — ИИ ещё раз, то же сообщение
    ok(press(f"mrr:{m1}", msg1) == 200, "вебхук принял «Переписать»")
    ok(any(e["message_id"] == msg1 and "ИИ-вступление №2" in e["text"] for e in tg("editMessageText")), "черновик переписан на месте")

    # 4. «Изменить» → текст ментора становится новым черновиком; старые кнопки больше не работают
    press(f"mre:{m1}", msg1)
    ok(sql(f"select awaiting_edit from meeting_reports where meeting_id='{m1}'") == "t", "бот ждёт исправленный текст")
    hook({"message": {"message_id": 9001, "chat": {"id": MENTOR_CHAT, "type": "private"}, "text": "Салем! Мой исправленный отчёт для Айлин 💡"}})
    d2 = last_draft()
    ok("Мой исправленный отчёт" in d2["text"], "пришёл новый черновик с моим текстом")
    msg2 = int(sql(f"select mentor_message_id from meeting_reports where meeting_id='{m1}'"))
    ok(msg2 != msg1 and sql(f"select source from meeting_reports where meeting_id='{m1}'") == "mentor", "черновик заменён, источник — ментор")
    press(f"mrs:{m1}", msg1)
    ok(sql(f"select status from meeting_reports where meeting_id='{m1}'") == "draft", "кнопка со старого черновика не отправляет")
    ok(hook({"callback_query": {"id": "x", "data": f"mrs:{m1}", "message": {"message_id": msg2, "chat": {"id": 1234, "type": "private"}}}}) == 200
       and sql(f"select status from meeting_reports where meeting_id='{m1}'") == "draft", "кнопка из чужого чата не отправляет")

    # 5. «Отправить» → в группу ученика уходит ровно текст черновика
    press(f"mrs:{m1}", msg2)
    to_group = [x for x in tg("sendMessage") if x["chat_id"] == GROUP_CHAT]
    ok(len(to_group) == 1 and to_group[0]["text"] == "Салем! Мой исправленный отчёт для Айлин 💡", "в группу ушёл одобренный текст, без шапки черновика")
    ok(sql(f"select status from meeting_reports where meeting_id='{m1}'") == "sent", "статус «отправлено»")
    press(f"mrs:{m1}", msg2)
    ok(len([x for x in tg("sendMessage") if x["chat_id"] == GROUP_CHAT]) == 1, "повторное нажатие не дублирует")
    page.reload()
    page.get_by_role("button", name=__import__("re").compile("Показать все встречи")).click()
    cards = page.get_by_role("button", name=__import__("re").compile("Индивидуальная"))
    seen = []
    for i in range(cards.count()):  # карточки раскрываются по одной
        cards.nth(i).click()
        st = page.get_by_test_id("meeting-report-status")
        expect(st).to_have_count(1)
        expect(st).not_to_have_text("")
        seen.append(st.inner_text())
    ok(any("Отчёт отправлен в группу" in t for t in seen), "в карточке: отчёт отправлен")
    ok(any("личный Telegram ещё не подключён" in t and "Подключить Telegram" in t and "Прислать черновик" in t for t in seen), "в карточке первой встречи: понятная подсказка, ссылка на подключение и кнопка")

    # 6. ИИ не ответил → черновик по шаблону с пометкой; «Не отправлять»
    m2 = new_meeting(page, AYLIN, "СЛОМАЙСЯ тест")
    d3 = last_draft()
    ok("ИИ не ответил" in d3["text"] and "Салем! Индивидуальная встреча · Айлин" in d3["text"], "без ИИ — шаблон, ментор предупреждён")
    ok(sql(f"select source from meeting_reports where meeting_id='{m2}'") == "template", "источник — шаблон")
    press(f"mrx:{m2}", int(sql(f"select mentor_message_id from meeting_reports where meeting_id='{m2}'")))
    ok(sql(f"select status from meeting_reports where meeting_id='{m2}'") == "skipped", "«Не отправлять» — пропущено")

    # 7. У ученика нет группы — черновик без кнопки «Отправить»
    sql(f"delete from student_telegram where student_id='{TIMUR}'")
    m3 = new_meeting(page, TIMUR, "план на четверть")
    d4 = last_draft()
    ok("не подключена к боту" in d4["text"], "предупреждение: группа не подключена")
    ok(f"mrs:{m3}" not in json.dumps(d4["reply_markup"]), "кнопки «Отправить» нет")

    # 8. Ученик не видит таблицу отчётов
    ok(sql("select count(*) from pg_policies where tablename='meeting_reports' and qual like '%is_admin%'") == "1", "читать отчёты может только ментор (RLS)")
    browser.close()

# убрать за собой: подключения Telegram нужны «чистыми» следующим тестам (e2e_reports, e2e_reminders)
sql("delete from mentor_telegram")
sql(f"delete from student_telegram where chat_id={GROUP_CHAT}")
print("ALL OK")
