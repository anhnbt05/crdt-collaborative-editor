FROM python:3.15-slim-bookworm@sha256:d774b04182cb28e408cc2857045ca7de23fcd4e813e901ea7c7038c0f43c8017 AS builder
WORKDIR /build
COPY pyproject.toml requirements.lock ./
COPY src ./src
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -c requirements.lock '.[redis]'

FROM python:3.15-slim-bookworm@sha256:d774b04182cb28e408cc2857045ca7de23fcd4e813e901ea7c7038c0f43c8017
ARG APP_COMMIT
LABEL org.opencontainers.image.title="SyncWrite AI" \
      org.opencontainers.image.source="https://github.com/anhnbt05/crdt-collaborative-editor" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision="${APP_COMMIT}"
RUN groupadd --gid 10002 syncwrite-ai \
    && useradd --uid 10002 --gid 10002 --no-create-home --shell /usr/sbin/nologin syncwrite-ai
COPY --from=builder /opt/venv /opt/venv
WORKDIR /app
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ACCESS_MODE=backend
USER 10002:10002
EXPOSE 8001
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=3)"
CMD ["python", "-m", "uvicorn", "syncwrite_ai.main:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "1"]
