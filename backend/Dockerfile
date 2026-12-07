# syntax=docker/dockerfile:1
# 백엔드 이미지. 단계를 나눠 최종 이미지에는 실행에 필요한 것만 넣는다
#   builder : 패키지를 설치할 때만 필요한 도구(컴파일러, poetry)로 가상환경을 만든다
#   test    : 테스트용 패키지와 테스트 코드까지 넣은 이미지 (CI·로컬 테스트용)
#   runtime : 실행용 (맨 아래 = 기본 대상. 배포는 이 단계를 빌드한다)

# ── builder ────────────────────────────────────────────────────
FROM python:3.11-slim-bookworm AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    POETRY_NO_INTERACTION=1 \
    POETRY_VIRTUALENVS_CREATE=false \
    VIRTUAL_ENV=/opt/venv \
    PATH=/opt/venv/bin:$PATH

# 미리 빌드된 패키지가 없는 환경(일부 CPU)에서 컴파일할 때만 쓰인다. 최종 이미지에는 들어가지 않는다
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
  && rm -rf /var/lib/apt/lists/*

# poetry 는 가상환경 밖(시스템 Python)에 설치한다: poetry 와 그 의존성이 가상환경에 섞여 최종 이미지로 넘어가지 않게
RUN /usr/local/bin/pip install poetry && /usr/local/bin/python -m venv /opt/venv

WORKDIR /app
# 의존성 목록만 먼저 복사한다: 코드만 바뀌면 아래 설치 단계는 캐시를 그대로 쓴다
# (poetry.toml 은 복사하지 않는다: 로컬용 설정이라 가상환경을 프로젝트 폴더에 새로 만들게 한다)
COPY pyproject.toml poetry.lock* ./
RUN /usr/local/bin/poetry install --only main --no-root --no-ansi \
  && find /opt/venv -type d -name "__pycache__" -prune -exec rm -rf {} +

# ── test ───────────────────────────────────────────────────────
FROM builder AS test

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

RUN /usr/local/bin/poetry install --with dev --no-root --no-ansi
COPY . /app
CMD ["sh", "-c", "alembic upgrade head && alembic check && pytest"]

# ── runtime ────────────────────────────────────────────────────
FROM python:3.11-slim-bookworm AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PATH=/opt/venv/bin:$PATH

# 일반 사용자로 실행한다 (root 권한 없음, 로그인 셸 없음, 홈 디렉터리 없음)
RUN groupadd --system --gid 10001 app \
  && useradd --system --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
# 실행에 필요한 것만: 앱 코드, 마이그레이션, 운영 스크립트 (테스트·부하 테스트 도구·문서는 넣지 않는다)
COPY --chown=app:app app ./app
COPY --chown=app:app alembic ./alembic
COPY --chown=app:app alembic.ini ./
COPY --chown=app:app scripts ./scripts

USER app
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
