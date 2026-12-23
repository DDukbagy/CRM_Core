#!/usr/bin/env bash
# 데모 DB 에 마이그레이션을 적용한다 (기본 DATABASE_URL 은 건드리지 않는다)
#   - 대상 주소는 env 파일의 DEMO_DATABASE_URL 에서만 읽는다. 값은 화면에 찍지 않고
#     이 스크립트가 띄우는 alembic 프로세스에만 DATABASE_URL 로 넘긴다.
#   - 나머지 설정은 scripts/local_env.sh 의 더미 값을 쓴다 (마이그레이션은 DB 주소만 필요).
#   - 쓸 수 있는 명령: current · heads · history · check · upgrade (downgrade 는 막는다)
#
#   scripts/demo_migrate.sh current
#   DEMO_PROJECT_REF=<프로젝트 ref> scripts/demo_migrate.sh upgrade
#
#   DEMO_ENV_FILE     DEMO_DATABASE_URL 이 들어 있는 env 파일 (기본: backend/.env)
#   DEMO_PROJECT_REF  데모 Supabase 프로젝트 ref. upgrade 에는 필수이고, 주소가 이 프로젝트가 아니면 멈춘다.
set -euo pipefail
BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${DEMO_ENV_FILE:-$BACKEND_DIR/.env}"
CMD="${1:-current}"

case "$CMD" in
  current|heads|history|check|upgrade) ;;
  *) echo "❌ 쓸 수 없는 명령: $CMD (current · heads · history · check · upgrade)"; exit 2 ;;
esac
if [ ! -f "$ENV_FILE" ]; then
  echo "❌ env 파일이 없다: $ENV_FILE (DEMO_ENV_FILE 로 위치를 알려 준다)"; exit 2
fi
if [ "$CMD" = "upgrade" ] && [ -z "${DEMO_PROJECT_REF:-}" ]; then
  echo "❌ upgrade 는 DEMO_PROJECT_REF(데모 Supabase 프로젝트 ref)가 있어야 한다"; exit 2
fi

cd "$BACKEND_DIR"
source scripts/local_env.sh
unset DB_SSL_DISABLE   # 원격 DB 는 SSL 로 붙는다

# 값은 변수로만 옮긴다. 출력하지 않는다.
DEMO_URL="$(DEMO_ENV_FILE_PATH="$ENV_FILE" poetry run python - <<'PY'
import os, sys
from dotenv import dotenv_values

sys.stdout.write(dotenv_values(os.environ["DEMO_ENV_FILE_PATH"]).get("DEMO_DATABASE_URL") or "")
PY
)"
if [ -z "$DEMO_URL" ]; then
  echo "❌ $ENV_FILE 에 DEMO_DATABASE_URL 이 없거나 비어 있다"; exit 2
fi
case "$DEMO_URL" in
  *localhost*|*127.0.0.1*) echo "❌ DEMO_DATABASE_URL 이 로컬 주소다"; exit 2 ;;
esac
if [ -n "${DEMO_PROJECT_REF:-}" ]; then
  case "$DEMO_URL" in
    *"$DEMO_PROJECT_REF"*) echo "✅ 대상 확인: 프로젝트 $DEMO_PROJECT_REF" ;;
    *) echo "❌ DEMO_DATABASE_URL 이 프로젝트 $DEMO_PROJECT_REF 의 주소가 아니다. 멈춘다"; exit 2 ;;
  esac
fi

export DATABASE_URL="$DEMO_URL"
unset DEMO_URL
case "$CMD" in
  upgrade) echo "▶ alembic upgrade head (데모 DB)"; poetry run alembic upgrade head ;;
  history) poetry run alembic history -r -5: ;;
  *) poetry run alembic "$CMD" ;;
esac
