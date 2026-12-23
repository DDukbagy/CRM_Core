# 환경변수 설정 (pydantic-settings)
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, List, Literal, Union

from pydantic import field_validator, Field, AliasChoices, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        extra="ignore",
        env_file_encoding="utf-8",
    )

    DATABASE_URL: str
    DB_ECHO: bool = False

    SUPABASE_URL: str
    SUPABASE_ANON_KEY: str
    SUPABASE_JWT_SECRET: str
    # 토큰의 aud. 예전 이름 SUPABASE_JWT_AUD 도 받는다
    SUPABASE_JWT_AUDIENCE: str = Field(
        default="authenticated",
        validation_alias=AliasChoices("SUPABASE_JWT_AUDIENCE", "SUPABASE_JWT_AUD"),
    )
    # 토큰의 iss. 비우면 SUPABASE_URL + /auth/v1 (커스텀 도메인 등으로 다를 때만 지정)
    SUPABASE_JWT_ISSUER: str | None = None

    SECRET_KEY: SecretStr
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    # 로컬 HS256 토큰 검증(Supabase 장애 때의 비상구). 평소에는 끄고, 장애 때만 운영자가 켠다
    LOCAL_JWT_FALLBACK_ENABLED: bool = False
    # 예약 실행(하루 한 번 도는 자동 정리)이 내부 주소를 부를 때 보내는 비밀 값. 비어 있으면 그 주소는 닫혀 있다
    CRON_SECRET: SecretStr | None = None
    # 토스페이먼츠 시크릿 키 (test_sk_... / live_sk_...). 없으면 앱 결제 API 는 503
    TOSS_SECRET_KEY: SecretStr | None = None
    # 구글 캘린더 연동 (OAuth 클라이언트). 셋 다 있어야 켜진다. REDIRECT_URI = <백엔드 주소>/google-calendar/callback
    GOOGLE_CLIENT_ID: str | None = None
    GOOGLE_CLIENT_SECRET: SecretStr | None = None
    GOOGLE_REDIRECT_URI: str | None = None

    # Super Admin
    SUPER_ADMIN_USER_ID: str | None = None
    SUPER_ADMIN_EMAIL: str | None = None

    # Sentry
    SENTRY_DSN: str | None = None
    SENTRY_ENVIRONMENT: str = "development"
    SENTRY_TRACES_SAMPLE_RATE: float = 0.1

    # 로그 형식: json(기본, 배포) / text(로컬에서 읽기 쉽게)
    LOG_FORMAT: Literal["json", "text"] = "json"

    CORS_ORIGIN_REGEX: str | None = Field(
        default=None,
        validation_alias=AliasChoices(
            "CORS_ORIGIN_REGEX",
            "CORS_ALLOW_ORIGIN_REGEX",
            "CORS_REGEX",
            "cors_origin_regex",
        ),
    )

    CORS_ALLOW_ORIGINS: Union[str, List[str]] = Field(
        default='["http://localhost:3000","http://localhost:8081","http://localhost:19006"]',
        validation_alias=AliasChoices(
            "CORS_ALLOW_ORIGINS",
            "CORS_ORIGINS",
            "CORS_ORIGIN",
            "cors_origins",
            "cors_origin",
        ),
    )

    @field_validator("CORS_ALLOW_ORIGINS", mode="before")
    def _parse_cors_allow_origins(cls, v: Any) -> List[str]:
        if isinstance(v, list):
            return v
        if v is None:
            return []
        s = str(v).strip()
        if not s:
            return []
        if s.startswith("["):
            try:
                parsed = json.loads(s)
                if isinstance(parsed, list):
                    return parsed
            except Exception:
                return []
        return [o.strip() for o in s.split(",") if o.strip()]

    @property
    def ASYNC_DATABASE_URL(self) -> str:
        """
        SQLAlchemy async driver URL
        postgresql+asyncpg:// -> 그대로 사용
        postgresql:// -> postgresql+asyncpg:// 로 변환
        postgres:// -> postgresql:// 로 변환 후 처리
        """
        url = self.DATABASE_URL
        if url.startswith("postgresql+asyncpg://"):
            return url
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        return url

    # CORS 허용 주소 목록 (JSON 배열 또는 쉼표 구분)
    @property
    def cors_origins(self) -> List[str]:
        v = self.CORS_ALLOW_ORIGINS

        if isinstance(v, list):
            return v

        s = str(v).strip()
        if not s:
            return []

        try:
            parsed = json.loads(s)
            if isinstance(parsed, list):
                return parsed
        except Exception:
            pass

        parts = [o.strip() for o in s.split(",") if o.strip()]
        return parts

    # 토큰 발급자(iss). 지정이 없으면 SUPABASE_URL + /auth/v1
    @property
    def SUPABASE_ISSUER(self) -> str:
        if self.SUPABASE_JWT_ISSUER and self.SUPABASE_JWT_ISSUER.strip():
            return self.SUPABASE_JWT_ISSUER.strip().rstrip("/")
        return self.SUPABASE_URL.rstrip("/") + "/auth/v1"

    # Supabase pooler 주소인지
    @property
    def DB_IS_POOLER(self) -> bool:
        return ".pooler.supabase.com" in self.DATABASE_URL


settings = Settings()