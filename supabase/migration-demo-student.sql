-- TODAY Scholars — пробный ученик для показа родителям на консультациях.
-- students.is_demo = true: вымышленный ученик, один на весь сайт. Его нет в реестре, посещаемости, группах, отчётах, рейтингах и истории;
-- открывается только со страницы «Пример для родителей» (/admin/demo).
-- reset_demo_student() создаёт его или возвращает исходные данные, даты считаются от сегодня. Все данные выдуманы.
-- Файл можно запускать повторно (сам ученик при этом не создаётся). Откат — rollback-demo-student.sql.

alter table public.students add column if not exists is_demo boolean not null default false;
create unique index if not exists students_one_demo on public.students (is_demo) where is_demo;

-- история действий: пробного ученика не пишем
create or replace function public.is_demo_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.students where id = p_student and is_demo);
$$;
revoke all on function public.is_demo_student(uuid) from public, anon, authenticated;

create or replace function public.activity_log_skip_demo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.student_id is not null and public.is_demo_student(new.student_id) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists activity_log_skip_demo on public.activity_log;
create trigger activity_log_skip_demo before insert on public.activity_log for each row execute function public.activity_log_skip_demo();

-- рейтинги учеников: без пробного
create or replace function public.my_book_rank()
returns table (accepted integer, place integer, total_students integer)
language sql stable security definer set search_path = public as $$
  with counts as (
    select s.id as student_id,
           count(b.id) filter (where b.status = 'accepted') as accepted
    from public.students s
    left join public.book_reports b on b.student_id = s.id
    where (coalesce(s.status, 'active') = 'active' and not s.is_demo) or s.id = public.current_user_student_id()
    group by s.id
  ),
  ranked as (
    select student_id, accepted, rank() over (order by accepted desc) as place from counts
  )
  select r.accepted::int, r.place::int, (select count(*) from counts)::int
  from ranked r
  where r.student_id = public.current_user_student_id();
$$;

create or replace function public.my_essay_rank()
returns table (accepted integer, place integer, total_students integer)
language sql stable security definer set search_path = public as $$
  with counts as (
    select s.id as student_id,
           count(distinct e.topic_id) filter (where e.status = 'accepted') as accepted
    from public.students s
    left join public.essay_submissions e on e.student_id = s.id
    where (coalesce(s.status, 'active') = 'active' and not s.is_demo) or s.id = public.current_user_student_id()
    group by s.id
  ),
  ranked as (
    select student_id, accepted, rank() over (order by accepted desc) as place from counts
  )
  select r.accepted::int, r.place::int, (select count(*) from counts)::int
  from ranked r
  where r.student_id = public.current_user_student_id();
$$;

-- поиск ученика при записи в группу: без пробного
create or replace function public.search_students_for_enrollment(p_query text)
returns table (id uuid, full_name text, class_name text, school text)
language sql stable security definer set search_path = public as $$
  select s.id, trim(s.last_name || ' ' || s.first_name), s.class_name, s.school
  from public.students s
  where (public.can_manage_sat() or public.is_head() or exists (
          select 1 from public.group_staff gs
          where gs.user_id = auth.uid() and (gs.ends_on is null or gs.ends_on >= current_date)
        ))
    and public.is_active_staff()
    and not s.is_demo
    and length(trim(coalesce(p_query, ''))) >= 2
    and (s.first_name || ' ' || s.last_name || ' ' || s.last_name || ' ' || s.first_name || ' ' || s.email)
        ilike '%' || trim(p_query) || '%'
  order by s.last_name, s.first_name
  limit 20;
$$;

create or replace function public.reset_demo_student()
returns uuid language plpgsql security definer set search_path = public as $fn$
declare
  t date := (now() at time zone 'Asia/Almaty')::date;
  sat date := t - ((extract(dow from t)::int + 1) % 7);       -- последняя суббота (групповая встреча)
  next_sat date := sat + 7;
  m int := extract(month from t)::int;
  y int := extract(year from t)::int - case when extract(month from t)::int >= 9 then 0 else 1 end;  -- начало учебного года
  q int := case when m in (9, 10) then 1 when m >= 11 then 2 when m <= 3 then 3 else 4 end;
  yr text := y || '–' || lpad(((y + 1) % 100)::text, 2, '0');
  yr_prev text := (y - 1) || '–' || lpad((y % 100)::text, 2, '0');
  term text := y || '-' || lpad(((y + 1) % 100)::text, 2, '0') || ':' || q;
  months text[] := array['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  m1 date := (date_trunc('month', t) - interval '1 month')::date;
  m2 date := (date_trunc('month', t) - interval '2 months')::date;
  s uuid;
  r record;
  mid uuid;
  aid uuid;
  start_d date := sat - 7 * 13;
  essay1 text := $e$The first time I opened a code editor, I expected something exciting to happen. Instead, I saw a black screen and one short message: "Syntax error." I had missed a single bracket, and I needed forty minutes to find it.

I was eleven, and I wanted to make a small game for my younger brother. He only asked for a cat that could jump over boxes. I thought it would take one evening. It took almost three weeks. The cat fell through the floor, jumped off the screen, and once simply disappeared. Each time I fixed one problem, another one appeared.

At first I was angry at the computer. Later I noticed that the computer was doing exactly what I had told it to do. The mistakes were mine, and that was good news, because it meant I could correct them. I began to keep a notebook where I wrote down every error and the way I solved it. By the end of the month the notebook had twenty-three pages, and my brother had his jumping cat.

This hobby changed the way I treat difficult things. When I do not understand a topic in physics, I no longer say that I am bad at it. I divide the problem into smaller parts and look for the place where my logic breaks. I use the same habit when I argue with friends: I try to find the exact point where we stopped understanding each other.

I still have that notebook on my desk. The code inside it is clumsy, and I would write it differently today. But it reminds me that patience is a skill, and that a missing bracket is never a reason to close the editor.$e$;
  essay2 text := $e$Last autumn our team lost a school hackathon before we had written a single line of code. We just did not know it yet.

There were four of us. Everyone had an idea, and everyone was sure that his own idea was the best. We spent two hours arguing about what to build. I was the loudest person in the room. When we finally chose my project, a map of safe bicycle routes, two of my teammates had already stopped talking. They did what I asked, but nobody suggested anything new.

In the evening our map did not load. I tried to fix it alone, because explaining the problem seemed slower than solving it. At the presentation we showed screenshots instead of a working program, and we finished ninth out of ten teams.

On the way home my friend Dias said quietly, "I knew why it was not loading. You did not ask." That sentence was worse than ninth place. I had been so busy leading that I had forgotten to listen.

For our next project I tried a simple rule: before any decision, each person speaks for one minute, and nobody interrupts. It felt strange at first, but the quietest member of our team turned out to have the best ideas about design. We also wrote down who was responsible for each part, so that asking for help stopped looking like weakness.

We did not win the next competition either. We came third. But this time all four of us stood on the stage, and each of us could explain the whole project. I learned that a team is not a group of people who help me finish my idea. It is a group of people whose ideas become better together.$e$;
  essay3 text := $e$My voice disappeared in front of thirty people, and all of them were looking at me.

I had prepared a five-minute speech about renewable energy for our mentoring group. At home I knew every word. I had practised in front of the mirror, and my mother had listened to me three times. But when I stood up, the first sentence was gone. I looked at my paper, and the letters did not make sense. After ten seconds of silence, which felt like an hour, I read the whole text without raising my eyes.

I wanted to forget that day. My mentor suggested something different. He asked me to give a talk every week, but only for one minute, and to speak about things I already loved: chess, trains, my grandmother's cooking. There was only one rule. I could not hold a paper.

The first minute was painful. The third was acceptable. During the fifth one, somebody laughed at my joke about a train that was so late that it arrived early for the next day. I remember that moment very clearly, because I realised that the audience was not waiting for my mistake. They simply wanted to hear a story.

Two months later I spoke about renewable energy again, to the same people. I still felt nervous, and my hands were cold. This time I had only three words written on my palm: problem, idea, example. I forgot one number and said so honestly, and nobody was upset.

Stepping out of my comfort zone was not one brave jump. It was a series of small steps, repeated every week until the frightening thing became an ordinary one. Now, when something scares me, I ask what the one-minute version of it would be, and I begin there.$e$;
  essay4 text := $e$I have always believed that a good decision feels good. This winter I learned that it is not always true.

In December I received two invitations for the same weekend. The first was the final of a chess tournament, for which I had been preparing since summer. The second was the presentation of our team project about air quality. My three teammates had worked on it for two months, and I was the only one who understood how the sensors sent their data.

At first I looked for a way to do both. I drew a timetable, counted the minutes between the two places, and even asked if the tournament could move my game. It could not. I was angry, although I did not know at whom.

I wrote down what would happen in each case. If I missed the tournament, I would lose a chance that belonged only to me. If I missed the presentation, three other people would lose something because of me. When I saw it on paper, the answer became clear, but it did not become pleasant. I called my coach and told him that I would not play.

On Saturday our sensors worked, and the jury asked many questions that only I could answer. In the evening I opened the tournament page and saw another boy's name in my place. I felt proud and sad at the same time, and I did not try to choose between these feelings.

I still think about that weekend. There will be other tournaments, and I am already preparing for the next one. What I will keep is the simple question that helped me: who else pays for my choice? It does not make decisions easier, but it makes them honest.$e$;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;

  select id into s from public.students where is_demo;
  if s is null then
    insert into public.students (first_name, last_name, email, is_demo)
    values ('Арчи', 'Тудеевский', 'demo@nologin.todayscholars.local', true) returning id into s;
  end if;

  delete from public.homework_assignments a
    where exists (select 1 from public.homework_items i where i.assignment_id = a.id and i.student_id = s)
      and not exists (select 1 from public.homework_items i where i.assignment_id = a.id and i.student_id <> s);
  delete from public.homework_items where student_id = s;
  delete from public.meetings where student_id = s;
  delete from public.essay_submissions where student_id = s;
  delete from public.book_reports where student_id = s;
  delete from public.portfolio_items where student_id = s;
  delete from public.student_works where student_id = s;
  delete from public.student_deadlines where student_id = s;
  delete from public.student_goals where student_id = s;
  delete from public.term_grades where student_id = s;

  update public.students set
    first_name = 'Арчи', last_name = 'Тудеевский', class_name = '9', school = 'Школа-лицей, Астана',
    education_system = 'Национальная', term_system = 'quarters', status = 'active', paused_at = null, pinned = false,
    ind_parity = null, avatar_url = 'data:image/svg+xml,%3Csvg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''%3E%3Crect width=''96'' height=''96'' fill=''%23223452''/%3E%3Cpath d=''M48 20v10'' stroke=''%23c9ae74'' stroke-width=''4''/%3E%3Ccircle cx=''48'' cy=''17'' r=''5'' fill=''%23c9ae74''/%3E%3Crect x=''22'' y=''30'' width=''52'' height=''40'' rx=''12'' fill=''%23c9ae74''/%3E%3Ccircle cx=''38'' cy=''48'' r=''6'' fill=''%23223452''/%3E%3Ccircle cx=''58'' cy=''48'' r=''6'' fill=''%23223452''/%3E%3Cpath d=''M38 60h20'' stroke=''%23223452'' stroke-width=''4'' stroke-linecap=''round''/%3E%3C/svg%3E', opportunity_limit = 5,
    mentor_note = 'Сильный интерес к программированию и робототехнике. Берётся за сложное, но откладывает письменные задания — поэтому каждую неделю ставим один небольшой письменный шаг. На групповых встречах стал выступать увереннее.',
    mentor_summary = jsonb_build_object(
      'monthlyComment', 'Довёл до прототипа проект с датчиками воздуха и впервые выступил без листа.',
      'nextMonthFocus', 'Собрать данные для исследования и подать заявку на конкурс научных проектов.'),
    gpa = jsonb_build_object('startMonthLabel', 'Старт менторства', 'start', 4.4, 'january2027', null, 'july2027', null),
    test_scores = jsonb_build_object('sat', null, 'ielts', null, 'satTarget', 1450, 'ieltsTarget', 7, 'cambridgeTest', 21, 'cambridgeTestTarget', 25,
      'cambridgeAttempts', jsonb_build_array(
        jsonb_build_object('id', 'cam-first', 'date', start_d, 'score', 17),
        jsonb_build_object('id', 'cam-2', 'date', sat - 14, 'score', 21))),
    sprint_tasks = '[]'::jsonb, academic_activities = '[]'::jsonb,
    growth_zones = jsonb_build_array(
      jsonb_build_object('id', 'gz-1', 'text', 'Планировать письменные задания заранее, а не в последний вечер'),
      jsonb_build_object('id', 'gz-2', 'text', 'Чаще просить помощи у команды')),
    monthly_focuses = jsonb_build_array(
      jsonb_build_object('id', 'mf-1', 'month', months[extract(month from m2)::int], 'title', 'Публичные выступления', 'description', 'Минутные выступления каждую неделю', 'achieved', true),
      jsonb_build_object('id', 'mf-2', 'month', months[extract(month from m1)::int], 'title', 'Проект, который решает проблему', 'description', 'Прототип датчика воздуха для класса', 'achieved', true),
      jsonb_build_object('id', 'mf-3', 'month', months[m], 'title', 'Исследование', 'description', 'Вопрос, гипотеза и план сбора данных', 'achieved', false)),
    books = jsonb_build_array(
      jsonb_build_object('id', 'demo-b1', 'title', 'Атомные привычки', 'author', 'Джеймс Клир', 'status', 'Прочитано'),
      jsonb_build_object('id', 'demo-b2', 'title', 'Краткие ответы на большие вопросы', 'author', 'Стивен Хокинг', 'status', 'Прочитано'),
      jsonb_build_object('id', 'demo-b3', 'title', 'Маленький принц', 'author', 'Антуан де Сент-Экзюпери', 'status', 'Прочитано'),
      jsonb_build_object('id', 'demo-b4', 'title', 'Гибкое сознание', 'author', 'Кэрол Дуэк', 'status', 'Читаю'),
      jsonb_build_object('id', 'demo-b5', 'title', 'Думай медленно… решай быстро', 'author', 'Даниэль Канеман', 'status', 'В планах')),
    skills = (
      select jsonb_agg(jsonb_build_object('id', s::text || '-skill-' || n, 'name', nm, 'status', st, 'notes', '', 'self1', a1, 'self2', null, 'mentor1', b1, 'mentor2', null, 'proof', pr) order by n)
      from (values
        (1, 'ИИ-грамотность', 'В процессе', 3, 3, 'Проверяет ответы ИИ по источникам'),
        (2, 'ИИ, автоматизация и данные', 'В процессе', 3, 3, 'Проект «Чистый воздух в классе»'),
        (3, 'Цифровая грамотность и гигиена', 'Освоен', 4, 4, ''),
        (4, 'Аналитическое и системное мышление', 'В процессе', 4, 4, 'Олимпиада по информатике'),
        (5, 'Творческое мышление', 'В процессе', 3, 3, ''),
        (6, 'Навык написания эссе', 'В процессе', 2, 3, '3 эссе приняты'),
        (7, 'Гибкость и устойчивость', 'В процессе', 3, 4, ''),
        (8, 'Любознательность и учёба всю жизнь', 'Освоен', 5, 4, '3 книги с отзывами'),
        (9, 'Тайм-менеджмент и самодисциплина', 'В процессе', 2, 2, ''),
        (10, 'Лидерство и работа в команде', 'В процессе', 3, 3, 'Команда проекта, 4 человека'),
        (11, 'Коммуникация и самопрезентация', 'В процессе', 2, 4, 'Выступление без листа'),
        (12, 'Активное слушание и эмпатия', 'К освоению', 3, 3, '')
      ) v(n, nm, st, a1, b1, pr)),
    career = jsonb_build_object(
      'directions', jsonb_build_array(
        jsonb_build_object('id', 'demo-dir-1', 'cluster', 'it', 'clusterName', 'IT и данные', 'specialty', 'Искусственный интеллект и ML', 'confidence', 'sure', 'status', 'approved', 'proposedAt', (sat - 21)::text),
        jsonb_build_object('id', 'demo-dir-2', 'cluster', 'it', 'clusterName', 'IT и данные', 'specialty', 'Робототехника и встраиваемые системы', 'confidence', 'think', 'status', 'approved', 'proposedAt', (sat - 21)::text)),
      'history', jsonb_build_array(
        jsonb_build_object('term', (array['I','II','III','IV'])[q] || ' четв · ' || yr, 'labels', jsonb_build_array('Искусственный интеллект и ML', 'Робототехника и встраиваемые системы'), 'at', (sat - 20)::text)),
      'entrance', jsonb_build_object('date', start_d, 'mbti', 'INTP-T', 'holland', '{"R":72,"I":94,"A":48,"S":41,"E":55,"C":63}'::jsonb,
        'values', '["Развитие","Творчество","Независимость","Польза людям","Дружба"]'::jsonb,
        'comment', 'Лучше всего включается, когда можно собрать и проверить руками.')),
    vision_map = jsonb_build_object(
      'academicYear', y || '–' || (y + 1), 'yearlyFocus', 'Найти своё направление в IT и довести один проект до результата', 'targetGpa', 4.8,
      'examTargets', jsonb_build_array(
        jsonb_build_object('id', 'demo-ex-1', 'name', 'Cambridge English', 'targetScore', '25 из 25', 'deadline', t + 150),
        jsonb_build_object('id', 'demo-ex-2', 'name', 'IELTS', 'targetScore', '7.0', 'deadline', t + 330)),
      'projects', jsonb_build_array(
        jsonb_build_object('id', 'demo-pr-1', 'title', 'Чистый воздух в классе', 'description', 'Датчик CO₂ и сайт, который подсказывает, когда проветрить кабинет', 'stage', 'Testing', 'progress', 70, 'deliverable', 'Работающий прототип в двух кабинетах'),
        jsonb_build_object('id', 'demo-pr-2', 'title', 'Исследование: CO₂ и внимание', 'description', 'Как воздух в классе влияет на результаты коротких тестов', 'stage', 'In Progress', 'progress', 30, 'deliverable', 'Статья и защита на конкурсе')),
      'softSkills', '[]'::jsonb, 'extracurriculars', '[]'::jsonb,
      'futureAcademicGoals', jsonb_build_array(
        jsonb_build_object('id', 'fac-1', 'text', 'Закончить год с GPA 4.8', 'status', 'In Progress'),
        jsonb_build_object('id', 'fac-2', 'text', 'Пройти на городской этап олимпиады по информатике', 'status', 'Done'),
        jsonb_build_object('id', 'fac-3', 'text', 'Написать 20 эссе за год', 'status', 'In Progress')),
      'futureOtherGoals', jsonb_build_array(
        jsonb_build_object('id', 'fot-1', 'text', 'Выступить перед аудиторией без листа', 'status', 'Done'),
        jsonb_build_object('id', 'fot-2', 'text', 'Поступить в летнюю школу по ИИ', 'status', 'Planned'),
        jsonb_build_object('id', 'fot-3', 'text', 'Научить младших основам Python', 'status', 'In Progress'))),
    monthly_progress_reviews = jsonb_build_array(
      jsonb_build_object('id', 'demo-mr-0', 'monthYear', months[m] || ' ' || extract(year from t)::int,
        'individualSessionsAttended', null, 'groupSessionsAttended', null, 'homeworkCompletion', 85,
        'personalFocus', 'Исследование', 'personalProgressNotes', 'Сформулировал вопрос и гипотезу, договаривается о замерах.',
        'academicStatus', '', 'problemSubjectsProgress', '', 'academicSkills', 'Ищет и проверяет источники на двух языках.',
        'mainProjectProgress', 'Датчик готов ко второму кабинету.', 'parallelActivities', 'Шахматный клуб, кружок робототехники.',
        'highlights', E'Вырос по Cambridge с 17 до 21 балла\nВыбрал вопрос исследования\nПодтвердил направление: ИИ и робототехника',
        'growthAreas', E'Начинать эссе в начале недели\nСобрать 12 замеров по плану',
        'mentorFeedback', 'Арчи нашёл тему, которая ему по-настоящему интересна, и это видно по подготовке. Сейчас главное — ровный темп: понемногу каждую неделю.',
        'studentReflection', ''),
      jsonb_build_object('id', 'demo-mr-1', 'monthYear', months[extract(month from m1)::int] || ' ' || extract(year from m1)::int,
        'individualSessionsAttended', 2, 'groupSessionsAttended', 4, 'homeworkCompletion', 90,
        'personalFocus', 'Проект, который решает проблему', 'personalProgressNotes', 'Собрал команду из четырёх человек и распределил роли.',
        'academicStatus', 'Четверть идёт ровно, сильные предметы — информатика и физика.', 'problemSubjectsProgress', 'Казахский язык: подтянул письменные работы.',
        'academicSkills', 'Учится формулировать вопрос исследования.', 'mainProjectProgress', 'Прототип датчика работает в одном кабинете.',
        'parallelActivities', 'Шахматный клуб, кружок робототехники.',
        'highlights', E'Прошёл на городской этап олимпиады по информатике\nСобрал работающий прототип датчика воздуха\nПринято эссе о работе в команде',
        'growthAreas', E'Начинать письменные задания раньше\nПросить помощи у команды',
        'mentorFeedback', 'Арчи заметно вырос как командный игрок: теперь он сначала слушает, потом решает. Дальше учимся планировать неделю так, чтобы эссе не оставались на последний вечер.',
        'studentReflection', 'Понял, что объяснить задачу быстрее, чем делать всё одному.'),
      jsonb_build_object('id', 'demo-mr-2', 'monthYear', months[extract(month from m2)::int] || ' ' || extract(year from m2)::int,
        'individualSessionsAttended', 2, 'groupSessionsAttended', 3, 'homeworkCompletion', 80,
        'personalFocus', 'Публичные выступления', 'personalProgressNotes', 'Каждую неделю — минутное выступление без листа.',
        'academicStatus', 'Хорошо закончил четверть.', 'problemSubjectsProgress', 'Казахский язык: разобрали план письменных работ.',
        'academicSkills', 'Структура эссе: начало, поворот, вывод.', 'mainProjectProgress', 'Выбрал проблему: душно в классах зимой.',
        'parallelActivities', 'Школьный хакатон, шахматный клуб.',
        'highlights', E'Выступил перед группой без листа\nПрочитал две книги и написал отзывы',
        'growthAreas', 'Планировать неделю заранее',
        'mentorFeedback', 'Первое выступление далось тяжело, но Арчи не отступил и выходил каждую неделю. Это главный результат месяца.',
        'studentReflection', 'Оказалось, слушатели не ждут моей ошибки.'))
  where id = s;

  -- групповые встречи по субботам и индивидуальные раз в две недели
  for r in
    select * from (values
      (0,  'group', 'present', 4.0, 4.0, 'Исследование: чем вопрос отличается от темы. Каждый сформулировал свой вопрос.', 'Записать гипотезу и три источника'),
      (7,  'group', 'present', 5.0, 4.0, 'Как искать источники и проверять их. Разбор примера исследования.', 'Найти 5 источников по своей теме'),
      (14, 'group', 'present', 5.0, 5.0, 'Презентации проектов: каждая команда — 5 минут и вопросы.', 'Исправить презентацию по замечаниям'),
      (21, 'group', 'late',    3.3, 4.0, 'Прототип за один вечер: что показать, если проект ещё не готов.', 'Собрать первый прототип'),
      (28, 'group', 'present', 5.0, 4.0, 'Интервью с пользователями: как спрашивать, чтобы узнать правду.', 'Поговорить с тремя людьми о проблеме'),
      (35, 'group', 'present', 5.0, 4.0, 'Проект, который решает проблему: ищем проблему вокруг себя.', 'Список из 10 проблем в школе'),
      (42, 'group', 'absent',  null, null, 'Дебаты: аргумент, пример, вывод.', ''),
      (49, 'group', 'present', 3.3, 4.0, 'Язык тела и голос: выступаем по минуте.', 'Записать на видео минутное выступление'),
      (56, 'group', 'present', 5.0, 3.0, 'От короля до TED: чем держат внимание.', 'Посмотреть выступление и разобрать начало'),
      (63, 'group', 'present', 5.0, 4.0, 'Структура эссе: начало, поворот, вывод.', 'Переписать начало своего эссе'),
      (3,  'individual', 'present', 5.0, 4.0, 'Выбрали вопрос исследования: как CO₂ в классе влияет на внимание. Составили план сбора данных на три недели.', 'Договориться с учителем о двух кабинетах'),
      (17, 'individual', 'present', 4.0, 4.0, 'Разобрали Cambridge: рост с 17 до 21 балла. Подтвердили направление: ИИ и робототехника.', 'Эссе на доработку: усилить вывод'),
      (31, 'individual', 'present', 5.0, 4.0, 'Роли в команде проекта. Обсудили, почему трудно просить помощи.', 'Написать каждому в команде, что он делает'),
      (45, 'individual', 'present', 3.3, 4.0, 'Подготовка к олимпиаде по информатике: план на две недели.', 'Решить 10 задач на графы'),
      (59, 'individual', 'present', 5.0, 4.0, 'Цели на четверть и расписание недели.', 'Вести план недели'),
      (73, 'individual', 'present', null, null, 'Знакомство: интересы, сильные стороны, входные тесты.', 'Заполнить Vision Map')
    ) v(back, fmt, att, amount, quality, summary, hw)
  loop
    insert into public.meetings (student_id, meeting_date, format, attendance, prev_homework, summary, homework, hw_amount, hw_quality5)
    values (s, sat - r.back, r.fmt, r.att, '', r.summary, r.hw, r.amount, r.quality) returning id into mid;
    if r.fmt = 'individual' then
      insert into public.meeting_mentor_notes (meeting_id, plan, reflection_preparation, reflection_engagement, reflection_goal, reflection_value, parent_win, parent_focus, parent_help)
      values (mid, 'Начать с того, что получилось. Потом один главный вопрос встречи.', 8, 9, 8, 9,
        'Сам предложил, как проверить свою гипотезу', 'Планирование письменных заданий', 'Спросите вечером, какой шаг по проекту был сегодня');
    end if;
  end loop;

  -- домашка: открытая к следующей субботе и закрытая с оценками
  for r in
    select * from (values
      ('Гипотеза и три источника', 'Одно предложение: что вы ожидаете увидеть и почему. Плюс три источника со ссылками.', 'project', next_sat, 'done', null, null, 0, 'Гипотеза: если CO₂ выше 1000 ppm, результаты коротких тестов падают.'),
      ('Эссе на тему из списка', '250–300 слов. Начните с момента, а не с общей фразы.', 'essay', next_sat, 'todo', null, null, 0, ''),
      ('Договориться о двух кабинетах для датчиков', 'Поговорить с классным руководителем и завучем.', 'none', next_sat, 'todo', null, null, 0, ''),
      ('Найти 5 источников по теме', 'Хотя бы два — на английском.', 'project', sat, 'done', 'done', 4, 0, 'Пять источников, два на английском.'),
      ('Исправить презентацию по замечаниям', 'Меньше текста, одна мысль на слайд.', 'project', sat - 7, 'done', 'done', 5, 0, 'Осталось 8 слайдов вместо 15.'),
      ('Собрать первый прототип', 'Работает хотя бы одна функция.', 'project', sat - 14, 'done', 'done', 5, 1, 'Датчик показывает CO₂ на экране.'),
      ('Поговорить с тремя людьми о проблеме', 'Записать ответы своими словами.', 'project', sat - 21, 'done', 'done', 4, 0, 'Два учителя и одноклассница.'),
      ('Прочитать книгу и написать отзыв', 'Что возьмёте для себя?', 'book', sat - 28, 'done', 'done', 4, 0, '')
    ) v(title, descr, sec, due, st, mark, qual, carry, answer)
  loop
    insert into public.homework_assignments (title, description, section, due_date, created_by, created_at)
    values (r.title, r.descr, r.sec, r.due, null, (r.due - 7)::timestamptz) returning id into aid;
    insert into public.homework_items (assignment_id, student_id, due_date, status, answer, submitted_at, mentor_mark, quality, marked_at, carry_count, created_at)
    values (aid, s, r.due, r.st, r.answer, case when r.st = 'done' then least((r.due - 1)::timestamptz, now()) end, r.mark, r.qual,
      case when r.mark is not null then r.due::timestamptz end, r.carry, (r.due - 7)::timestamptz);
  end loop;

  -- эссе
  for r in
    select * from (values
      (9,  essay1, 'accepted', 60, 58, 7, 8, 7, 9, 'Сильная деталь — блокнот с ошибками. В следующий раз покажи, где ты применил этот подход вне программирования, на одном примере.'),
      (12, essay2, 'accepted', 38, 36, 8, 8, 7, 9, 'Честно и по делу. Фраза Диаса — лучший момент эссе. Вывод сильный.'),
      (5,  essay3, 'accepted', 18, 16, 8, 9, 8, 9, 'Начало сразу держит внимание. Рост по сравнению с первым эссе виден: меньше общих фраз, больше сцен.'),
      (20, essay4, 'submitted', 2, null, null, null, null, null, '')
    ) v(num, body, st, sent, rev, a, b, c, d, comment)
  loop
    insert into public.essay_submissions (student_id, topic_id, version, body, word_count, status, submitted_at, reviewed_at, score_structure, score_content, score_language, score_topic, mentor_comment, created_at)
    select s, tp.id, 1, r.body, array_length(regexp_split_to_array(trim(r.body), '\s+'), 1), r.st, now() - make_interval(days => r.sent), now() - make_interval(days => r.rev),
      r.a, r.b, r.c, r.d, r.comment, now() - make_interval(days => r.sent)
    from public.essay_topics tp where tp.number = r.num;
  end loop;

  insert into public.book_reports (student_id, book_id, title, author, review, status, mentor_comment, submitted_at, reviewed_at) values
    (s, 'demo-b1', 'Атомные привычки', 'Джеймс Клир', 'Взял правило двух минут: начинаю эссе с одного предложения, и дальше уже легче продолжать. Ещё сделал список привычек на неделю.', 'accepted', 'Хорошо, что сразу применил.', now() - interval '55 days', now() - interval '53 days'),
    (s, 'demo-b2', 'Краткие ответы на большие вопросы', 'Стивен Хокинг', 'Больше всего запомнилась глава про искусственный интеллект: важно не только что он умеет, но и какие цели мы ему ставим.', 'accepted', 'Свяжи эту мысль со своим направлением.', now() - interval '34 days', now() - interval '32 days'),
    (s, 'demo-b3', 'Маленький принц', 'Антуан де Сент-Экзюпери', 'Перечитал и понял по-другому: взрослые в книге заняты цифрами и не замечают главного. Хочу не забывать спрашивать «зачем».', 'accepted', '', now() - interval '12 days', now() - interval '11 days');

  insert into public.term_grades (student_id, academic_year, term_number, gpa, verified)
    select s, yr_prev, n, g, true from (values (1, 4.3), (2, 4.4), (3, 4.4), (4, 4.5)) v(n, g);
  insert into public.term_grades (student_id, academic_year, term_number, gpa, verified)
    select s, yr, n, g, true from (values (1, 4.6), (2, 4.7), (3, 4.8)) v(n, g) where n < q;

  insert into public.student_goals (student_id, term, title, target, done, note, sort) values
    (s, term, 'Написать эссе', 5, 3, '', 1),
    (s, term, 'Провести замеры воздуха', 12, 4, 'Два кабинета, утро и после обеда', 2),
    (s, term, 'Решить олимпиадные задачи', 40, 28, '', 3);

  insert into public.student_deadlines (student_id, title, category, due_date, notes, status, created_by_admin, result) values
    (s, 'Олимпиада по информатике — городской этап', 'olympiad', t + 16, 'Повторить графы и динамику', 'planned', true, null),
    (s, 'Конкурс научных проектов — заявка', 'contest', t + 30, 'Аннотация до 200 слов', 'planned', true, null),
    (s, 'Летняя школа по искусственному интеллекту — заявка', 'program', t + 58, 'Мотивационное письмо', 'planned', true, null),
    (s, 'Олимпиада по информатике — районный этап', 'olympiad', sat - 24, '', 'submitted', true, 'advanced'),
    (s, 'Школьный хакатон', 'hackathon', sat - 52, 'Карта безопасных велодорожек', 'submitted', true, 'prize');

  insert into public.portfolio_items (student_id, kind, category, title, organization, role, description, grade_levels, timing, hours_per_week, weeks_per_year, recognition, strength, status, sort) values
    (s, 'activity', 'research', 'Чистый воздух в классе', 'Школьная команда, 4 человека', 'Руководитель команды', 'Собрал датчик CO₂ и сайт с подсказками; тестируем в двух кабинетах', '{9}', 'school', 4, 24, null, null, 'approved', 1),
    (s, 'activity', 'club', 'Кружок робототехники', 'Школьная лаборатория', 'Участник, помогаю новичкам', 'Программирую контроллеры, веду занятия по Python для 6 учеников', '{8,9}', 'all_year', 3, 34, null, null, 'approved', 2),
    (s, 'activity', 'sport', 'Шахматный клуб', 'Городской шахматный клуб', 'Игрок школьной команды', 'Тренировки и турниры, разбираю партии с младшими', '{8,9}', 'all_year', 3, 36, null, null, 'approved', 3),
    (s, 'activity', 'volunteer', 'Компьютерная помощь старшим', 'Районная библиотека', 'Волонтёр', 'Учу пользоваться телефоном и госуслугами, 15 посетителей', '{9}', 'break', 5, 6, null, null, 'approved', 4),
    (s, 'honor', 'award', 'Олимпиада по информатике — прошёл на городской этап', '', '', '', '{9}', null, null, null, 'regional', 'strong', 'approved', 1),
    (s, 'honor', 'award', 'Школьный хакатон — 3 место', '', '', '', '{9}', null, null, null, 'school', 'medium', 'approved', 2);

  insert into public.student_works (student_id, kind, title, status, problem, goal, team, my_role, results, question, hypothesis, supervisor, competition, stages, mentor_comment, sort) values
    (s, 'project', 'Чистый воздух в классе', 'active', 'Зимой в классах душно: к пятому уроку все устают, а окна никто не открывает.',
      'Показывать, когда пора проветрить', '4 человека', 'Датчик, сайт и координация', 'Прототип работает в одном кабинете, 3 интервью с учителями', '', '', '', '',
      jsonb_build_array(
        jsonb_build_object('id', 'st1', 'title', 'Поговорить с учителями и учениками', 'due', sat - 28, 'done', true),
        jsonb_build_object('id', 'st2', 'title', 'Собрать датчик', 'due', sat - 14, 'done', true),
        jsonb_build_object('id', 'st3', 'title', 'Проверить в двух кабинетах', 'due', t + 14, 'done', false),
        jsonb_build_object('id', 'st4', 'title', 'Показать директору', 'due', t + 35, 'done', false)),
      'Хороший темп. Следующий шаг — второй кабинет, чтобы было с чем сравнить.', 1),
    (s, 'research', 'CO₂ и внимание учеников', 'active', '', '', '', '', '',
      'Влияет ли уровень CO₂ в классе на результаты коротких тестов на внимание?', 'При CO₂ выше 1000 ppm результаты ниже', 'Учитель физики', 'Конкурс научных проектов',
      jsonb_build_array(
        jsonb_build_object('id', 'rs1', 'title', 'Вопрос и гипотеза', 'due', sat, 'done', true),
        jsonb_build_object('id', 'rs2', 'title', 'Собрать данные: 12 замеров', 'due', t + 21, 'done', false),
        jsonb_build_object('id', 'rs3', 'title', 'Анализ и графики', 'due', t + 40, 'done', false),
        jsonb_build_object('id', 'rs4', 'title', 'Статья и защита', 'due', t + 60, 'done', false)),
      '', 2);

  return s;
end;
$fn$;
revoke all on function public.reset_demo_student() from public, anon;
grant execute on function public.reset_demo_student() to authenticated;

notify pgrst, 'reload schema';
