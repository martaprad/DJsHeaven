# ============================================================
# DJsHeaven Backend - Dockerfile (Python 3.12 + FastAPI)
# ============================================================
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# 1. Copiamos e instalamos dependencias primero para aprovechar la caché de capas de Docker
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 2. Copiamos el código fuente de la aplicación y tests
COPY app ./app
COPY tests ./tests

# 3. Ejecutamos el contenedor como usuario sin privilegios (buena práctica de seguridad)
RUN useradd --create-home --shell /bin/bash appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
