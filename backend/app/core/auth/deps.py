# 인증 의존성: 토큰 꺼내기·검증, 현재 사용자 조회(최초 로그인 시 생성), 역할 검사
from __future__ import annotations

import base64
import json
import secrets
import logging
from dataclasses import dataclass
from typing import Optional, Any
from urllib.parse import unquote
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer, OAuth2PasswordBearer
from jose import jwt as jose_jwt
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_session
from app.core.auth.supabase_jwt import (
    SupabaseJWTError,
    SupabaseJWTExpired,
    verify_supabase_access_token,
)
from app.domains.users.models import User

bearer = HTTPBearer(auto_error=False)
bearer_optional = HTTPBearer(auto_error=False)

logger = logging.getLogger("auth")

# 백엔드가 직접 발급한 HS256 토큰 검증 설정 (Supabase 폴백)
LOCAL_SECRET_KEY = settings.SECRET_KEY.get_secret_value()
LOCAL_ALGORITHM = settings.ALGORITHM


@dataclass
class CurrentUser:
    id: str
    email: Optional[str]
    phone: Optional[str]
    username: str
    display_name: str
    role: str
    status: str
    is_active: bool


# 토큰 파싱
def _parse_sub_to_uuid(sub: str | None) -> UUID:
    if not sub:
        raise HTTPException(status_code=401, detail="Invalid token: missing sub")
    try:
        return UUID(str(sub))
    except (ValueError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid token: malformed sub")


# JIT 생성 시 겹치지 않는 username 만들기
def _make_username(user_id: UUID, email: str | None) -> str:
    base = (email.split("@")[0] if email else f"user_{str(user_id)[:8]}")
    return base[:30]


def _maybe_b64decode(s: str) -> str:
    """
    Supabase auth cookie는 환경/버전에 따라 base64- prefix 또는 URL 인코딩이 섞일 수 있어
    최대한 관대하게 디코딩한다.
    """
    s = s.strip()
    if s.startswith("base64-"):
        b64 = s[len("base64-") :]
        pad = "=" * (-len(b64) % 4)
        try:
            return base64.urlsafe_b64decode((b64 + pad).encode("utf-8")).decode("utf-8")
        except Exception:
            return s
    return s


def _extract_access_token_from_supabase_cookie_value(raw: str) -> Optional[str]:
    """
    sb-*-auth-token 쿠키 값에서 access_token 추출
    - 쿠키 값이 JSON 또는 JSON이 base64/url-encoded인 케이스가 많음
    """
    if not raw:
        return None

    val = unquote(raw)
    val = _maybe_b64decode(val)

    # express cookie 처럼 "j:" prefix 있을 수 있음
    if val.startswith("j:"):
        val = val[2:]

    try:
        obj: Any = json.loads(val)
    except Exception:
        return None

    def pick(d: Any) -> Optional[str]:
        if isinstance(d, dict):
            if isinstance(d.get("access_token"), str):
                return d["access_token"]
            # 중첩된 형태의 쿠키 값
            for k in ("currentSession", "session", "data"):
                v = d.get(k)
                if isinstance(v, dict) and isinstance(v.get("access_token"), str):
                    return v["access_token"]
        if isinstance(d, list) and d:
            first = d[0]
            if isinstance(first, dict) and isinstance(first.get("access_token"), str):
                return first["access_token"]
        return None

    return pick(obj)


def _get_supabase_cookie_access_token(request: Request) -> Optional[str]:
    """
    쿠키 중 sb-*-auth-token 패턴을 찾아 access_token만 뽑아낸다.
    (Authorization 헤더가 정상적으로 온다면 이건 보험 역할)
    """
    for name, value in request.cookies.items():
        if name.startswith("sb-") and name.endswith("-auth-token"):
            token = _extract_access_token_from_supabase_cookie_value(value)
            if token:
                return token
    return None


# 토큰 검증
def _verify_local_hs256_token(token: str) -> dict:
    if not LOCAL_SECRET_KEY:
        logger.error("local jwt verify: missing LOCAL_SECRET_KEY")
        raise HTTPException(status_code=401, detail="Invalid token")

    try:
        return jose_jwt.decode(token, LOCAL_SECRET_KEY, algorithms=[LOCAL_ALGORITHM])
    except Exception as e:
        logger.warning("local jwt fallback: rejected (%s)", type(e).__name__)
        raise HTTPException(status_code=401, detail="Invalid token")


def _supabase_failure_reason(e: SupabaseJWTError) -> str:
    """Supabase 검증이 실패한 원인 (형식·키 불일치·JWKS 조회 실패 등). 토큰 내용은 넣지 않는다."""
    cause = e.__cause__
    if cause is None:
        return str(e)
    return f"{type(cause).__name__}: {cause}"


async def verify_any_access_token(token: str) -> dict:
    """
    - Supabase access token 검증 시도
    - 실패하면 비상구 설정(LOCAL_JWT_FALLBACK_ENABLED)이 켜져 있을 때만 로컬 HS256 검증
    """
    try:
        return await verify_supabase_access_token(
            token=token,
            supabase_url=settings.SUPABASE_URL,
            jwt_secret=settings.SUPABASE_JWT_SECRET,
            issuer_override=settings.SUPABASE_ISSUER,
            audience=settings.SUPABASE_JWT_AUDIENCE,
        )
    except SupabaseJWTExpired:
        raise HTTPException(status_code=401, detail="Token expired")
    except SupabaseJWTError as e:
        if not settings.LOCAL_JWT_FALLBACK_ENABLED:
            # 원인(형식·키 불일치·JWKS 조회 실패 등)만 남긴다. 토큰은 남기지 않는다
            logger.warning("supabase jwt rejected: reason=%s", _supabase_failure_reason(e))
            raise HTTPException(status_code=401, detail="Invalid token")
        payload = _verify_local_hs256_token(token)
        logger.warning(
            "local jwt fallback used: sub=%s reason=%s",
            payload.get("sub"),
            _supabase_failure_reason(e),
        )
        return payload


# access token 꺼내기
async def get_access_token_optional(
    request: Request,
    cred: HTTPAuthorizationCredentials | None = Depends(bearer_optional),
) -> Optional[str]:
    # Authorization: Bearer 우선
    if cred and cred.scheme.lower() == "bearer":
        return cred.credentials

    # Supabase cookie에서 access_token 추출
    token = _get_supabase_cookie_access_token(request)
    if token:
        return token

    return None


# 요청에서 access token 꺼내기 (없으면 401)
async def get_access_token(
    request: Request,
    cred: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> str:
    # Authorization: Bearer 우선
    if cred and cred.scheme.lower() == "bearer":
        return cred.credentials

    # Supabase cookie에서 access_token 추출
    token = _get_supabase_cookie_access_token(request)
    if token:
        return token

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")


# 토큰이 있으면 검증한 claims, 없으면 None (비로그인 허용 API)
async def get_claims_optional(
    token: Optional[str] = Depends(get_access_token_optional),
) -> Optional[dict]:
    if not token:
        return None
    return await verify_any_access_token(token)


# 토큰 검증 후 claims (필수)
async def get_claims(token: str = Depends(get_access_token)) -> dict:
    return await verify_any_access_token(token)


# 최초 관리자 지정
async def _maybe_bootstrap_super_admin(
    *,
    user: User,
    claims: dict,
    session: AsyncSession,
) -> User:
    """
    부트스트랩 규칙:
    - settings.SUPER_ADMIN_USER_ID == user.id 이거나
    - settings.SUPER_ADMIN_EMAIL == claims.email (또는 user.email) 이면
      -> user.role=ADMIN, user.status=ACTIVE, user.is_active=True 로 강제 승격
    - 이미 ADMIN이면 아무것도 안 함
    """
    target_id = (getattr(settings, "SUPER_ADMIN_USER_ID", None) or "").strip()
    target_email = (getattr(settings, "SUPER_ADMIN_EMAIL", None) or "").strip().lower()

    claim_email = (claims.get("email") or "").strip().lower()
    user_email = ((user.email or "")).strip().lower()

    is_match = False
    if target_id and str(user.id) == target_id:
        is_match = True
    if target_email and (claim_email == target_email or user_email == target_email):
        is_match = True

    if not is_match:
        return user

    if (user.role or "").strip().upper() == "ADMIN":
        return user

    user.role = "ADMIN"
    user.status = "ACTIVE"
    user.is_active = True

    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


def _super_admin_targets() -> tuple[str, str]:
    return (
        (getattr(settings, "SUPER_ADMIN_USER_ID", None) or "").strip(),
        (getattr(settings, "SUPER_ADMIN_EMAIL", None) or "").strip().lower(),
    )


def is_super_admin(user: "CurrentUser") -> bool:
    """환경변수로 지정한 최고 관리자인지 (SUPER_ADMIN_USER_ID 또는 SUPER_ADMIN_EMAIL)"""
    target_id, target_email = _super_admin_targets()
    return bool(
        (target_id and str(user.id) == target_id)
        or (target_email and (user.email or "").strip().lower() == target_email)
    )


# 누구나 스스로 시작할 수 있는 로그인 방식 (Supabase 토큰의 amr.method): 이메일 인증 코드·링크, 소셜 로그인(카카오·구글)
SELF_SERVICE_METHODS = {"otp", "magiclink", "oauth"}


def _signed_in_by_self_service(claims: dict) -> bool:
    """본인이 스스로 시작한 로그인(이메일 인증 코드·소셜 로그인)인지. 정보가 없으면 비밀번호 로그인으로 본다"""
    methods = claims.get("amr") or []
    return any(isinstance(m, dict) and m.get("method") in SELF_SERVICE_METHODS for m in methods)


# 현재 사용자 조회 (최초 로그인 시 생성)
async def _get_or_create_user_from_claims(
    claims: dict,
    session: AsyncSession,
) -> CurrentUser:
    sub = claims.get("sub")
    email = claims.get("email")
    phone = claims.get("phone")

    user_uuid = _parse_sub_to_uuid(sub)

    result = await session.execute(select(User).where(User.id == user_uuid))
    user = result.scalar_one_or_none()

    # 탈퇴한 계정은 같은 Supabase 계정으로 다시 로그인해도 막는다 (개인정보는 이미 익명화됨)
    if user is not None and (user.status or "").upper() == "WITHDRAWN":
        raise HTTPException(status_code=403, detail="탈퇴한 계정입니다.")

    # 처음 로그인한 사용자는 여기서 만든다
    if user is None:
        # 고객은 직접 가입하지 않는다: 강사·담당자가 등록해 둔 이메일이면 그 정보로 만들고 담당 강사를 연결한다.
        # 등록이 없는데 이메일 인증 코드나 소셜 로그인으로 들어온 경우는 막는다 (누구나 스스로 계정을 만들 수 없게).
        # 비밀번호 로그인(운영자가 만든 강사·관리자 계정)은 지금까지처럼 만든다.
        from app.domains.onboarding.repository import CustomerRegistrationRepository

        registration = await CustomerRegistrationRepository(session).claim(email)
        # 최고 관리자는 등록해 줄 사람이 없다: 환경변수에 지정한 이메일이면 등록 없이도 만든다 (아래에서 ADMIN 으로 올린다)
        is_bootstrap_admin = bool(email) and (email or "").strip().lower() == _super_admin_targets()[1]
        if registration is None and _signed_in_by_self_service(claims) and not is_bootstrap_admin:
            await session.rollback()
            # 앱은 로그인 직후 요청을 여러 개 동시에 보낸다. 다른 요청이 방금 등록을 가져가 회원을 만들었으면 그 회원으로 진행한다
            # (claim 의 UPDATE 는 앞 요청의 commit 을 기다린 뒤 돌아오므로, 여기서 다시 읽으면 만들어진 회원이 보인다)
            user = (await session.execute(select(User).where(User.id == user_uuid))).scalar_one_or_none()
            if user is None:
                raise HTTPException(status_code=403, detail="등록되지 않은 이메일입니다. 담당 강사에게 등록을 요청해 주세요.")

    if user is None:
        username_base = _make_username(user_uuid, email)
        display_name = (claims.get("user_metadata", {}) or {}).get("full_name")
        display = (registration.display_name if registration else None) or display_name or email or phone or "사용자"
        # 등록된 역할로 만든다. 고객이면 등록한 강사가 담당 강사가 된다. 강사는 관리자의 등록이 곧 승인이라 바로 ACTIVE
        new_role = registration.role if registration else "CUSTOMER"
        profile = (
            dict(
                phone=registration.phone, birth_date=registration.birth_date, gender=registration.gender,
                lesson_purpose=registration.lesson_purpose,
                manager_id=registration.instructor_id if registration.role == "CUSTOMER" else None,
            )
            if registration else {}
        )
        registration_id = registration.id if registration else None

        for i in range(5):
            suffix = "" if i == 0 else "_" + secrets.token_hex(2)
            username = (username_base + suffix)[:40]

            new_user = User(
                id=user_uuid,
                username=username,
                email=email,
                display_name=display,
                role=new_role,
                status="ACTIVE",
                is_active=True,
                password=None,
                **profile,
            )
            session.add(new_user)

            try:
                if registration_id is not None:
                    await session.flush()  # 회원 행이 먼저 있어야 등록이 그 회원을 가리킬 수 있다
                    await CustomerRegistrationRepository(session).bind(registration_id, user_uuid)
                await session.commit()
                await session.refresh(new_user)
                user = new_user
                break
            except IntegrityError:
                await session.rollback()
                if registration_id is not None:
                    # rollback 으로 등록을 가져간 것도 되돌려졌다 → 다시 가져간다 (그사이 다른 요청이 가져갔으면 아래 재조회가 처리)
                    await CustomerRegistrationRepository(session).claim(email)
                # 동시에 생성된 경우 재조회
                result = await session.execute(select(User).where(User.id == user_uuid))
                existing = result.scalar_one_or_none()
                if existing is not None:
                    user = existing
                    break
                # 같은 이메일이 다른 계정(id)에 이미 있으면 재시도해도 실패한다
                # 예: Supabase에서 계정을 지우고 같은 이메일로 다시 가입
                if email:
                    taken = await session.execute(select(User.id).where(User.email == email))
                    if taken.scalar_one_or_none() is not None:
                        logger.warning("JIT provisioning blocked: email already used by another account (sub=%s)", user_uuid)
                        raise HTTPException(
                            status_code=409,
                            detail="이미 다른 계정에 등록된 이메일입니다. 관리자에게 문의하세요.",
                        )

        if user is None:
            raise HTTPException(status_code=500, detail="Failed to provision user")

        if new_role == "INSTRUCTOR":
            # 승인된 강사는 기본 캘린더를 바로 쓸 수 있어야 한다 (관리자 승인 때와 같다)
            from app.domains.calendar.repository import CalendarRepository

            await CalendarRepository(session).ensure_default(user.id)
            await session.refresh(user)

    # 지정된 최초 관리자면 ADMIN 으로 올림
    user = await _maybe_bootstrap_super_admin(user=user, claims=claims, session=session)

    role = ((user.role or "CUSTOMER").strip()).upper()
    acc_status = ((getattr(user, "status", "ACTIVE") or "ACTIVE").strip()).upper()
    active_flag = bool(getattr(user, "is_active", True))

    return CurrentUser(
        id=str(user.id),
        email=user.email,
        phone=phone,
        username=user.username,
        display_name=user.display_name,
        role=role,
        status=acc_status,
        is_active=active_flag,
    )


# 로그인했으면 현재 사용자, 아니면 None
async def get_current_user_optional(
    claims: Optional[dict] = Depends(get_claims_optional),
    session: AsyncSession = Depends(get_session),
) -> Optional[CurrentUser]:
    if claims is None:
        return None
    return await _get_or_create_user_from_claims(claims, session)


# 현재 사용자 (로그인 필수)
async def get_current_user(
    claims: dict = Depends(get_claims),
    session: AsyncSession = Depends(get_session),
) -> CurrentUser:
    return await _get_or_create_user_from_claims(claims, session)


oauth2_scheme_optional = OAuth2PasswordBearer(tokenUrl="token", auto_error=False)


# 역할 검사
def require_role(allowed_roles: set[str]):
    """
    - is_active=False → 전 역할 차단
    - status=SUSPENDED → 차단
    - INSTRUCTOR/CONTENT_MANAGER는 status=ACTIVE 아니면 차단(승인 대기)
    """
    allowed = {r.strip().upper() for r in allowed_roles}

    def _guard(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if not user.is_active:
            raise HTTPException(status_code=403, detail="Inactive account")

        role = (user.role or "").strip().upper()
        acc_status = (user.status or "ACTIVE").strip().upper()

        if role not in allowed:
            raise HTTPException(status_code=403, detail="Insufficient role")

        if acc_status == "SUSPENDED":
            raise HTTPException(status_code=403, detail="Suspended account")

        if role in {"INSTRUCTOR", "CONTENT_MANAGER"} and acc_status != "ACTIVE":
            raise HTTPException(status_code=403, detail="Approval pending")

        return user

    return _guard


# 이 사용자가 해당 강사의 스태프인지
async def _is_staff_of_instructor(
    session: AsyncSession,
    *,
    instructor_id: str,
    staff_user_id: str,
) -> bool:
    res = await session.execute(
        text(
            """
            select 1
            from public.instructor_staff
            where instructor_id = :instructor_id
              and staff_user_id = :staff_user_id
            limit 1
            """
        ),
        {"instructor_id": instructor_id, "staff_user_id": staff_user_id},
    )
    return res.first() is not None


# 강사 본인 또는 그 강사의 스태프만 허용
def require_instructor_or_staff(instructor_id: str):
    async def _guard(
        user: CurrentUser = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ) -> CurrentUser:
        role = (user.role or "").upper()

        if role == "ADMIN":
            return user

        if role == "INSTRUCTOR" and str(user.id) == str(instructor_id):
            return user

        if role == "CONTENT_MANAGER":
            ok = await _is_staff_of_instructor(
                session,
                instructor_id=str(instructor_id),
                staff_user_id=str(user.id),
            )
            if ok:
                return user

        raise HTTPException(status_code=403, detail="Insufficient role")

    return _guard

def require_cron_secret(request: Request) -> None:
    """예약 실행 전용 주소의 보호: 요청 헤더 X-Cron-Secret 이 서버 설정 CRON_SECRET 과 같아야 한다

    서버에 값이 없으면 주소 자체가 없는 것처럼 404 (빈 값끼리 맞아서 열리는 일이 없게 한다).
    """
    expected = settings.CRON_SECRET
    expected_value = expected.get_secret_value() if hasattr(expected, "get_secret_value") else expected  # 테스트는 문자열로 바꿔 넣는다
    if not expected_value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
    given = request.headers.get("X-Cron-Secret") or ""
    if not secrets.compare_digest(given.encode(), str(expected_value).encode()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid cron secret")
