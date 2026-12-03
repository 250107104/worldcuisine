FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app/backend
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

WORKDIR /app
COPY . .

RUN useradd --create-home --uid 10001 appuser && chown -R appuser:appuser /app
USER appuser

ENV PORT=8000
EXPOSE 8000
# Migrate, then serve. $PORT is provided by hosting platforms; defaults to 8000.
CMD ["sh", "-c", "cd /app/backend && python -c \"import os, sys; print('CWD:', os.getcwd()); print('FILES:', os.listdir('/app/backend')); print('SYS.PATH:', sys.path); import app.main; print('IMPORT OK')\""]
