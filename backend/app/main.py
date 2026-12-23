# FastAPI 앱 진입점: 미들웨어·예외 처리·도메인 라우터 등록
from __future__ import annotations

import logging

import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestLoggingMiddleware
from app.domains.auth.router import router as auth_router
from app.domains.booking.router import router as booking_router
from app.domains.calendar.router import router as calendar_router
from app.domains.lesson_notes.router import router as lesson_note_router
from app.domains.chat.router import router as chat_router
from app.domains.legal.router import router as legal_router
from app.domains.onboarding.router import router as onboarding_router
from app.domains.google_calendar.router import router as google_calendar_router
from app.domains.instructor.router import router as instructor_router
from app.domains.matching.router import router as matching_router
from app.domains.notifications.router import router as notifications_router
from app.domains.payment.router import router as payment_router
from app.domains.passes.router import router as passes_router
from app.domains.posts.router import router as posts_router
from app.domains.promotions.router import router as promotions_router
from app.domains.users.router import router as users_router
from app.core.health import router as health_router

logger = logging.getLogger(__name__)

configure_logging(settings.LOG_FORMAT)

# Sentry
if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.SENTRY_ENVIRONMENT,
        traces_sample_rate=settings.SENTRY_TRACES_SAMPLE_RATE,
        integrations=[
            StarletteIntegration(transaction_style="endpoint"),
            FastApiIntegration(transaction_style="endpoint"),
        ],
        send_default_pii=False,
    )
    logger.info("Sentry initialized (env=%s)", settings.SENTRY_ENVIRONMENT)

limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])

app = FastAPI()
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# 미들웨어 (나중에 추가될수록 먼저 실행됨)
app.add_middleware(SlowAPIMiddleware)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,  # Bearer 토큰만 사용, 쿠키 없음
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

# 라우터 (미들웨어 설정 이후 등록)
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(users_router)
app.include_router(instructor_router)
app.include_router(matching_router)
app.include_router(calendar_router)
app.include_router(booking_router)
app.include_router(lesson_note_router)
app.include_router(payment_router)
app.include_router(passes_router)
app.include_router(posts_router)
app.include_router(promotions_router)
app.include_router(notifications_router)
app.include_router(chat_router)
app.include_router(google_calendar_router)
app.include_router(legal_router)
app.include_router(onboarding_router)

logger.info("CORS origins: %s", settings.cors_origins)
logger.info("CORS regex: %s", settings.CORS_ORIGIN_REGEX)

# 루트 경로 (서버 동작 확인용)
@app.get("/")
async def root():
    return {"status": "ok"}
