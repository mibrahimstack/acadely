# syntax=docker/dockerfile:1
# Stages:
#   deps  production dependencies only
#   dev   + test tools; the source is mounted from the host and reloaded on change
#         (docker compose --profile dev up ai-engine-dev). Windows Smart App Control
#         blocks some compiled dependencies (ormsgpack, used by LangGraph checkpoints),
#         so local development runs the engine here, in Linux. See README "Windows notes".
#   (last) the production image
FROM python:3.13.18-slim-trixie AS deps

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

RUN pip install --no-cache-dir uv==0.13.10

WORKDIR /srv
COPY services/ai-engine/pyproject.toml services/ai-engine/uv.lock ./
RUN uv sync --frozen --no-dev

FROM deps AS dev
RUN uv sync --frozen
ENV PATH="/srv/.venv/bin:$PATH" \
    # Bind mounts from Windows don't deliver file events into the Linux VM.
    WATCHFILES_FORCE_POLLING=true
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "app"]

FROM deps
COPY services/ai-engine/app ./app

RUN useradd --system --uid 10001 acadely
USER acadely
# "python" in `docker compose exec` (backups, debugging) is the app's interpreter.
ENV PATH="/srv/.venv/bin:$PATH"

EXPOSE 8000
CMD [".venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
