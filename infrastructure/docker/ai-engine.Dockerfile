# syntax=docker/dockerfile:1
FROM python:3.13.18-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

RUN pip install --no-cache-dir uv==0.13.10

WORKDIR /srv
COPY services/ai-engine/pyproject.toml services/ai-engine/uv.lock ./
RUN uv sync --frozen --no-dev

COPY services/ai-engine/app ./app

RUN useradd --system --uid 10001 acadely
USER acadely

EXPOSE 8000
CMD [".venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
