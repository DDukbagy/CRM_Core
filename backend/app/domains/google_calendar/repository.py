# 구글 캘린더 연결과 레슨 일정 동기화
from __future__ import annotations

import base64
import hashlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlencode, urlsplit
from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
from jose import JWTError, jwt
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from app.core import google
from app.core.auth.deps import CurrentUser
from app.core.config import settings
from app.core.logging import log_event
from app.domains.booking.models import Booking, BookingSlot
from app.domains.calendar.models import Calendar, TimeSlot
from app.domains.google_calendar.models import GoogleCalendarLink
from app.domains.google_calendar.schemas import GoogleCalendarStatus
from app.domains.users.models import User

logger = logging.getLogger(__name__)

STATE_PURPOSE = "google-calendar"
STATE_MINUTES = 10
TIME_ZONE = "Asia/Seoul"
# 구글 캘린더에 올라가 있어야 하는 예약 상태. 취소 신청 중은 아직 수업이 잡혀 있는 상태다
ON_CALENDAR = {"CONFIRMED", "CANCEL_REQUESTED", "COMPLETED", "NO_SHOW"}


def _secret() -> str:
    return settings.SECRET_KEY.get_secret_value()


def _fernet() -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(_secret().encode()).digest()))


def event_id(booking_id: int, user_id: UUID) -> str:
    """구글 일정 id (소문자 a-v 와 숫자만 허용). 예약과 사람으로 정해지므로 다시 올려도 같은 일정이다."""
    return f"crm{booking_id}u{user_id.hex}"


def _allowed_return(return_to: str) -> bool:
    """돌아갈 주소는 우리 앱 주소(CORS 허용 목록)만: 아무 주소로나 보내는 통로가 되지 않게"""
    parts = urlsplit(return_to)
    return parts.scheme in ("http", "https") and f"{parts.scheme}://{parts.netloc}" in settings.cors_origins


class GoogleCalendarRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    # 연결

    async def status(self, user: CurrentUser) -> GoogleCalendarStatus:
        link = await self.session.get(GoogleCalendarLink, UUID(str(user.id)))
        return GoogleCalendarStatus(
            available=google.is_configured(), connected=link is not None, connected_at=link.created_at if link else None
        )

    def consent_url(self, user: CurrentUser, return_to: str) -> str:
        """구글 동의 화면 주소. state 에 누가·어디로 돌아갈지를 서명해 넣는다 (콜백은 로그인 없이 불린다)."""
        if not google.is_configured():
            raise HTTPException(status_code=503, detail="구글 캘린더 연동이 설정되지 않았습니다.")
        if not _allowed_return(return_to):
            raise HTTPException(status_code=400, detail="돌아갈 주소가 올바르지 않습니다.")
        state = jwt.encode(
            {"sub": str(user.id), "return_to": return_to, "purpose": STATE_PURPOSE,
             "exp": datetime.now(timezone.utc) + timedelta(minutes=STATE_MINUTES)},
            _secret(), algorithm="HS256",
        )
        return google.consent_url(state)

    async def finish_consent(self, state: str, code: Optional[str], error: Optional[str]) -> str:
        """구글이 돌려보낸 콜백 처리. 돌아갈 앱 주소(결과가 붙은)를 돌려준다. state 가 틀리면 400."""
        try:
            claims = jwt.decode(state, _secret(), algorithms=["HS256"])
            user_id = UUID(claims["sub"])
            return_to = claims["return_to"]
            if claims.get("purpose") != STATE_PURPOSE or not _allowed_return(return_to):
                raise ValueError
        except (JWTError, KeyError, ValueError):
            raise HTTPException(status_code=400, detail="연결 요청이 만료되었거나 올바르지 않습니다. 앱에서 다시 시도해 주세요.")

        def back(result: str) -> str:
            return f"{return_to}{'&' if '?' in return_to else '?'}{urlencode({'google_calendar': result})}"

        if error or not code:
            return back("cancelled")
        try:
            tokens = await google.exchange_code(code)
        except google.GoogleError as exc:
            logger.warning("Google code exchange failed: %s", exc.code)
            return back("failed")
        refresh_token = tokens.get("refresh_token")
        if not refresh_token or await self.session.get(User, user_id) is None:
            return back("failed")

        encrypted = _fernet().encrypt(refresh_token.encode()).decode()
        await self.session.execute(
            insert(GoogleCalendarLink)
            .values(user_id=user_id, refresh_token=encrypted)
            .on_conflict_do_update(index_elements=["user_id"], set_={"refresh_token": encrypted})
        )
        await self.session.commit()
        log_event("google_calendar.connected", actor_id=str(user_id))
        await self._sync_upcoming(user_id)
        return back("connected")

    async def disconnect(self, user: CurrentUser) -> None:
        """연결 해제: 구글에 권한 취소를 알리고 저장한 토큰을 지운다 (이미 올라간 일정은 그대로 둔다)"""
        link = await self.session.get(GoogleCalendarLink, UUID(str(user.id)))
        if not link:
            return
        token = self._decrypt(link)
        if token:
            await google.revoke(token)
        await self.session.delete(link)
        await self.session.commit()
        log_event("google_calendar.disconnected", actor_id=str(user.id))

    # 동기화

    async def sync_booking(self, booking_id: int) -> None:
        """예약 상태를 강사와 고객의 구글 캘린더에 맞춘다. 예약 상태를 commit 한 뒤에 부른다.

        부가 기능이라 실패해도 예외를 올리지 않는다 (구글 장애가 예약 확정·취소를 막으면 안 된다).
        """
        try:
            booking = await self.session.get(Booking, booking_id)
            if booking is None:
                return
            host_id = await self.session.scalar(select(Calendar.host_id).where(Calendar.id == booking.calendar_id))
            links = (await self.session.execute(
                select(GoogleCalendarLink).where(GoogleCalendarLink.user_id.in_([u for u in (host_id, booking.guest_id) if u]))
            )).scalars().all()
            if not links:
                return
            names = dict((await self.session.execute(
                select(User.id, User.display_name).where(User.id.in_([u for u in (host_id, booking.guest_id) if u]))
            )).all())
            slots = (await self.session.execute(
                select(TimeSlot).join(BookingSlot, BookingSlot.time_slot_id == TimeSlot.id)
                .where(BookingSlot.booking_id == booking.id).order_by(TimeSlot.start_time)
            )).scalars().all()
            for link in links:
                other = names.get(booking.guest_id if link.user_id == host_id else host_id) or ""
                await self._sync_one(link, booking, slots, other)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Google calendar sync failed: booking=%s error=%s", booking_id, type(exc).__name__)

    async def _sync_upcoming(self, user_id: UUID) -> None:
        """방금 연결한 사람의 앞으로 있을 확정 레슨을 올린다 (연결 전에 확정된 것)"""
        from app.core.clock import today_kst

        rows = await self.session.execute(
            select(Booking.id)
            .outerjoin(Calendar, Calendar.id == Booking.calendar_id)
            .where(Booking.status.in_(("CONFIRMED", "CANCEL_REQUESTED")), Booking.when >= today_kst(),
                   (Booking.guest_id == user_id) | (Calendar.host_id == user_id))
        )
        for booking_id in rows.scalars().all():
            await self.sync_booking(booking_id)

    async def _sync_one(self, link: GoogleCalendarLink, booking: Booking, slots: list[TimeSlot], other_name: str) -> None:
        token = self._decrypt(link)
        if not token:
            return
        try:
            access_token = await google.refresh_access_token(token)
            if booking.status in ON_CALENDAR and slots:
                await google.upsert_event(access_token, {
                    "id": event_id(booking.id, link.user_id),
                    "summary": f"골프 레슨 · {other_name}" if other_name else "골프 레슨",
                    "description": booking.topic or "",
                    "start": {"dateTime": datetime.combine(booking.when, slots[0].start_time).isoformat(), "timeZone": TIME_ZONE},
                    "end": {"dateTime": datetime.combine(booking.when, slots[-1].end_time).isoformat(), "timeZone": TIME_ZONE},
                })
            elif booking.status == "CANCELLED":
                await google.delete_event(access_token, event_id(booking.id, link.user_id))
        except google.GoogleError as exc:
            if exc.code == "invalid_grant":
                # 사용자가 구글 쪽에서 권한을 끊었다: 더는 쓸 수 없는 토큰이므로 연결을 지운다
                await self.session.execute(delete(GoogleCalendarLink).where(GoogleCalendarLink.user_id == link.user_id))
                await self.session.commit()
                log_event("google_calendar.link_revoked", actor_id=str(link.user_id))
                return
            logger.warning("Google calendar event failed: booking=%s code=%s status=%s", booking.id, exc.code, exc.status)

    def _decrypt(self, link: GoogleCalendarLink) -> Optional[str]:
        try:
            return _fernet().decrypt(link.refresh_token.encode()).decode()
        except InvalidToken:
            logger.warning("Google calendar token cannot be decrypted: user=%s", link.user_id)
            return None
