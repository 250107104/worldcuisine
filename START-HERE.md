# Запуск WorldCuisine

Каждый участник запускает проект на своём компьютере. Понадобятся Python 3.12, PostgreSQL и браузер. Для установки зависимостей и загрузки рецептов нужен интернет.

## 1. Подготовьте папку и базу

Распакуйте ZIP полностью. В VS Code откройте папку, в которой видны `index.html` и `backend`. Выберите **Terminal → New Terminal**.

Запустите PostgreSQL и создайте пустую базу `worldcuisine_auth`. В pgAdmin подключитесь к серверу и выберите **Databases → Create → Database**. Если пользуетесь `psql`, подключитесь к базе `postgres` и выполните `CREATE DATABASE worldcuisine_auth;`. PgAdmin нужен только для управления базой по желанию. Если такая база уже содержит данные от этой версии WorldCuisine, используйте её. Если она принадлежит другой версии проекта, создайте новую базу с другим именем и укажите его в `.env`.

## 2. Настройте проект

Команды выполняйте по одной строке. Если терминал уже открыт в папке `backend`, пропустите `cd backend`.

### Windows (PowerShell)

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
```

Если команда `py` отсутствует, проверьте `python --version`. С установленным Python 3.12 можно создать окружение командой `python -m venv .venv`.

### Mac (zsh)

```bash
cd backend
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
[ -f .env ] || cp .env.example .env
.venv/bin/python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Откройте `backend/.env` в VS Code. Вместо `YOUR_PASSWORD` укажите свой пароль PostgreSQL. Если ваш пользователь, порт или имя базы отличаются от значений в шаблоне, исправьте их в `DATABASE_URL`. Символы пароля, служебные для URL, нужно закодировать. Например, `@` записывается как `%40`. После `JWT_SECRET_KEY=` вставьте ключ из терминала и сохраните файл.

## 3. Запустите сайт

Из папки `backend` выполните миграции, затем запустите FastAPI.

**Windows**

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.check_setup
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

**Mac**

```bash
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m app.check_setup
.venv/bin/python -m uvicorn app.main:app --reload
```

Проверка должна вывести `PostgreSQL OK`, `Migrations OK`, `JWT configuration OK` и `SETUP OK`. Запускайте Uvicorn после этих сообщений. Оставьте терминал открытым. Когда появится `Uvicorn running`, откройте [WorldCuisine](http://127.0.0.1:8000/index.html). Для запуска используется FastAPI, кнопка **Go Live** не нужна.

Проверьте **Profile → Create an account → Register**, затем войдите. После входа добавьте блюдо в **Watchlist**. Гость может смотреть рецепты, а кнопки сохранения и отзывов ведут на страницу входа. Аккаунт, профиль, **Watchlist**, **Favorites**, отметки **Tried**, оценки и отзывы хранятся в PostgreSQL. Один рецепт можно одновременно добавить в Watchlist и Favorites и оставить к нему отзыв. Выйдите через **Profile → Log out**, откройте приватное окно по тому же адресу и войдите снова. Списки, отзывы и счётчики подтянутся из той же базы. Просмотренные рецепты и штампы Culinary Passport тоже сохраняются в PostgreSQL.

## 4. Обновление с предыдущего ZIP

1. Остановите старый FastAPI через **Ctrl+C**. Распакуйте новый архив в отдельную папку и скопируйте старый `backend/.env` в новый `backend`, чтобы подключиться к той же базе. В новой папке выполните команды из шагов 2–3. Существующие аккаунты доступны через **Log in**.
2. Откройте сайт в исходном браузере по тому же адресу и войдите в прежний аккаунт. В **Profile** нажмите **Import browser data**, если кнопка появилась. Если раньше вы открывали `http://localhost:8000`, используйте именно его для переноса. Старые данные привязаны к адресу, профилю браузера и ID аккаунта.
3. Импорт добавляет недостающие записи. Уже сохранённые в базе отзывы и оценки сохраняют текущие значения. Даты перенесённых записей отражают время импорта. Если перенос записи не удался, она остаётся в браузере и её можно перенести повторно.

## Как посмотреть записи в базе

В pgAdmin откройте **worldcuisine_auth → Query Tool** или подключитесь к этой базе через `psql`:

```sql
SELECT user_id, dish_id, kind, added_at FROM collection_entries ORDER BY added_at DESC;
SELECT user_id, dish_id, text, created_at, updated_at FROM reviews ORDER BY updated_at DESC;
SELECT user_id, dish_id, stars FROM ratings;
```

`kind` принимает значения `watchlist`, `favorites` и `tried`. В каждой таблице `user_id` связывает запись с аккаунтом из `users`.

[Swagger](http://127.0.0.1:8000/docs) доступен отдельно. Сайт добавляет рецепт в PostgreSQL при первом сохранении, получая его из TheMealDB. Для предварительного заполнения каталога Swagger можно выполнить `-m app.import_catalog` тем же Python из виртуального окружения.

При следующих запусках достаточно запущенного PostgreSQL и команды `uvicorn` из папки `backend`. Если закрыли только браузер, откройте ссылку снова.
