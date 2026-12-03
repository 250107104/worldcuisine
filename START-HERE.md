# Запуск WorldCuisine

Каждый участник запускает проект на своём компьютере. Понадобятся Python 3.12, PostgreSQL и браузер. Для установки зависимостей и загрузки рецептов нужен интернет.

## 1. Подготовьте папку и базу

Распакуйте ZIP полностью. В VS Code откройте папку, в которой видны `index.html` и `backend`. Выберите **Terminal → New Terminal**.

Запустите PostgreSQL и создайте пустую базу `worldcuisine_auth`. При использовании pgAdmin подключитесь к серверу и выберите **Databases → Create → Database**. Если такая база уже содержит данные от этой версии WorldCuisine, используйте её. Если она принадлежит другой версии проекта, создайте новую базу с другим именем и укажите его в `.env`.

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
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

**Mac**

```bash
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m uvicorn app.main:app --reload
```

Оставьте терминал открытым. Когда появится `Uvicorn running`, откройте [WorldCuisine](http://127.0.0.1:8000/index.html). Для запуска используется FastAPI, кнопка **Go Live** не нужна.

Проверьте **Profile → Create an account → Register**, затем войдите. После входа добавьте блюдо в **Watchlist**. Гость может смотреть рецепты, а кнопки сохранения и отзывов ведут на страницу входа. Аккаунт и профиль хранятся в PostgreSQL. Watchlist, избранное, оценки и отзывы сайта сохраняются для каждого аккаунта в текущем браузере.

[Swagger](http://127.0.0.1:8000/docs) доступен отдельно. Для заполнения каталога Swagger выполните `-m app.import_catalog` тем же Python из виртуального окружения. Для формы регистрации и просмотра рецептов на сайте импорт не требуется.

При следующих запусках достаточно запущенного PostgreSQL и команды `uvicorn` из папки `backend`. Если закрыли только браузер, откройте ссылку снова.
