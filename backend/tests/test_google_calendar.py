# 구글 캘린더 연동: 연결(동의 → 콜백 → 토큰 저장), 예약 확정·취소 때 일정 올리기·지우기
# 구글 서버는 부르지 않는다. app.core.google 의 호출 함수를 가짜로 바꾼다.
from __future__ import annotations

import uuid
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
import pytest_asyncio
from pydantic import SecretStr
from sqlalchemy import text

from app.core import google
from app.core.clock import today_kst
from app.core.config import settings
from app.domains.google_calendar.repository import event_id
from tests.conftest import insert_booking, insert_customer_pass, insert_user

pytestmark = pytest.mark.asyncio

APP_URL = "http://app.test"
DAY = today_kst() + timedelta(days=5)


class FakeGoogle:
    """구글 대역: 어떤 일정을 올리고 지웠는지 기록한다"""

    def __init__(self):
        self.events: dict[str, dict] = {}     # 지금 캘린더에 있는 일정 (id → 내용)
        self.deleted: list[str] = []
        self.revoked: list[str] = []
        self.refresh_error: google.GoogleError | None = None
        self.event_error: google.GoogleError | None = None
        self.tokens = {"access_token": "access-1", "refresh_token": "refresh-secret-1"}

    async def exchange_code(self, code: str) -> dict:
        if code == "bad":
            raise google.GoogleError("invalid_grant", 400)
        return self.tokens

    async def refresh_access_token(self, refresh_token: str) -> str:
        if self.refresh_error:
            raise self.refresh_error
        return f"access-for-{refresh_token}"

    async def upsert_event(self, access_token: str, event: dict) -> None:
        if self.event_error:
            raise self.event_error
        self.events[event["id"]] = {**event, "_token": access_token}

    async def delete_event(self, access_token: str, event_id: str) -> None:
        self.events.pop(event_id, None)
        self.deleted.append(event_id)

    async def revoke(self, token: str) -> None:
        self.revoked.append(token)


@pytest_asyncio.fixture
async def fake_google(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "client-id")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", SecretStr("client-secret"))
    monkeypatch.setattr(settings, "GOOGLE_REDIRECT_URI", "http://api.test/google-calendar/callback")
    monkeypatch.setattr(settings, "CORS_ALLOW_ORIGINS", [APP_URL])
    fake = FakeGoogle()
    for name in ("exchange_code", "refresh_access_token", "upsert_event", "delete_event", "revoke"):
        monkeypatch.setattr(google, name, getattr(fake, name))
    return fake


@pytest_asyncio.fixture
async def lesson(actor, db_conn_and_sessionmaker):
    """강사(host)·담당 고객(guest)·09~10, 10~11 시간 2개·5일 뒤 신청 중인 2시간 예약 1건"""
    act, people = actor
    async with db_conn_and_sessionmaker() as session:
        host = await insert_user(session, "INSTRUCTOR", display_name="김프로")
        guest = await insert_user(session, "CUSTOMER", manager_id=host, display_name="이고객")
        cal = (await session.execute(
            text("insert into public.calendars (topics, description, host_id) values ('[]'::jsonb, '', :h) returning id"), {"h": str(host)},
        )).scalar_one()
        slots = [
            (await session.execute(
                text(f"insert into public.time_slots (start_time, end_time, weekdays, is_active, calendar_id)"
                     f" values ('{a}'::time, '{b}'::time, '[0,1,2,3,4,5,6]'::jsonb, true, :c) returning id"), {"c": cal},
            )).scalar_one()
            for a, b in (("09:00", "10:00"), ("10:00", "11:00"))
        ]
        cp = await insert_customer_pass(session, guest, host)
        booking = await insert_booking(session, when=DAY, status="REQUESTED", slot_id=slots[0], guest_id=guest, customer_pass_id=cp)
        await session.execute(
            text('insert into public.booking_slots (booking_id, time_slot_id, "when", holds_slot) values (:b, :s, :d, true)'),
            {"b": booking, "s": slots[1], "d": DAY},
        )
        await session.commit()
    people.update(host=(host, "INSTRUCTOR"), guest=(guest, "CUSTOMER"))
    return act, {"host": host, "guest": guest, "booking": booking}


async def _connect(act, who: str, code: str = "ok", **params) -> str:
    """연결 시작 → 구글 콜백까지. 콜백이 보내는 주소(Location)를 돌려준다."""
    r = await act(who).post("/google-calendar/connect", json={"return_to": f"{APP_URL}/settings"})
    assert r.status_code == 200, r.text
    state = parse_qs(urlsplit(r.json()["url"]).query)["state"][0]
    r = await act(who).get("/google-calendar/callback", params={"state": state, "code": code, **params}, follow_redirects=False)
    assert r.status_code == 303, r.text
    return r.headers["location"]


async def test_connect_stores_an_encrypted_token(lesson, fake_google, db_conn_and_sessionmaker):
    act, ids = lesson
    assert (await act("guest").get("/google-calendar")).json() == {"available": True, "connected": False, "connected_at": None}

    r = await act("guest").post("/google-calendar/connect", json={"return_to": f"{APP_URL}/settings"})
    url = urlsplit(r.json()["url"])
    query = parse_qs(url.query)
    assert f"{url.scheme}://{url.netloc}{url.path}" == google.AUTH_URL
    assert query["scope"] == [google.SCOPE] and query["access_type"] == ["offline"] and query["client_id"] == ["client-id"]

    assert await _connect(act, "guest") == f"{APP_URL}/settings?google_calendar=connected"
    assert (await act("guest").get("/google-calendar")).json()["connected"] is True
    assert (await act("host").get("/google-calendar")).json()["connected"] is False
    async with db_conn_and_sessionmaker() as session:
        stored = (await session.execute(text("select refresh_token from public.google_calendar_links where user_id = :u"), {"u": str(ids["guest"])})).scalar_one()
    assert "refresh-secret-1" not in stored


async def test_connect_is_refused_for_bad_input(lesson, fake_google, monkeypatch):
    act, ids = lesson
    assert (await act("guest").post("/google-calendar/connect", json={"return_to": "https://evil.example/x"})).status_code == 400
    assert (await act("guest").get("/google-calendar/callback", params={"state": "not-a-token", "code": "ok"})).status_code == 400
    # 동의 화면에서 취소했거나 구글이 code 를 거절하면 연결되지 않고 앱으로 돌아간다
    assert await _connect(act, "guest", error="access_denied") == f"{APP_URL}/settings?google_calendar=cancelled"
    assert await _connect(act, "guest", code="bad") == f"{APP_URL}/settings?google_calendar=failed"
    fake_google.tokens = {"access_token": "a"}  # refresh token 이 없으면 나중에 쓸 수 없다
    assert await _connect(act, "guest") == f"{APP_URL}/settings?google_calendar=failed"
    assert (await act("guest").get("/google-calendar")).json()["connected"] is False

    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", None)
    assert (await act("guest").get("/google-calendar")).json()["available"] is False
    assert (await act("guest").post("/google-calendar/connect", json={"return_to": f"{APP_URL}/settings"})).status_code == 503


async def test_confirm_puts_the_lesson_on_both_calendars_and_cancel_removes_it(lesson, fake_google):
    act, ids = lesson
    await _connect(act, "host")
    await _connect(act, "guest")
    assert fake_google.events == {}  # 신청 중인 예약은 올리지 않는다

    r = await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/confirm", json={"topic": "드라이버"})
    assert r.status_code == 200, r.text
    host_event = fake_google.events[event_id(ids["booking"], ids["host"])]
    guest_event = fake_google.events[event_id(ids["booking"], ids["guest"])]
    assert len(fake_google.events) == 2
    assert host_event["summary"] == "골프 레슨 · 이고객" and guest_event["summary"] == "골프 레슨 · 김프로"
    assert host_event["description"] == "드라이버"
    assert host_event["start"] == {"dateTime": f"{DAY}T09:00:00", "timeZone": "Asia/Seoul"}
    assert host_event["end"] == {"dateTime": f"{DAY}T11:00:00", "timeZone": "Asia/Seoul"}   # 2시간 레슨은 일정 하나
    assert host_event["_token"] == "access-for-refresh-secret-1"

    r = await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/cancel", json={"reason": "우천"})
    assert r.status_code == 200, r.text
    assert fake_google.events == {} and len(fake_google.deleted) == 2


async def test_only_connected_people_get_events(lesson, fake_google):
    act, ids = lesson
    await _connect(act, "guest")
    assert (await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/confirm")).status_code == 200
    assert list(fake_google.events) == [event_id(ids["booking"], ids["guest"])]


async def test_connecting_later_uploads_already_confirmed_lessons(lesson, fake_google):
    act, ids = lesson
    assert (await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/confirm")).status_code == 200
    assert fake_google.events == {}
    await _connect(act, "host")
    assert list(fake_google.events) == [event_id(ids["booking"], ids["host"])]


async def test_google_failure_does_not_block_the_booking(lesson, fake_google):
    act, ids = lesson
    await _connect(act, "host")
    fake_google.event_error = google.GoogleError("event_error", 500)
    r = await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/confirm")
    assert r.status_code == 200 and r.json()["status"] == "CONFIRMED"
    assert (await act("host").get("/google-calendar")).json()["connected"] is True


async def test_revoked_access_removes_the_link(lesson, fake_google):
    act, ids = lesson
    await _connect(act, "host")
    fake_google.refresh_error = google.GoogleError("invalid_grant", 400)   # 사용자가 구글 계정에서 권한을 끊었다
    assert (await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/confirm")).status_code == 200
    assert (await act("host").get("/google-calendar")).json()["connected"] is False


async def test_disconnect_revokes_and_forgets_the_token(lesson, fake_google):
    act, ids = lesson
    await _connect(act, "guest")
    assert (await act("guest").delete("/google-calendar")).status_code == 204
    assert fake_google.revoked == ["refresh-secret-1"]
    assert (await act("guest").get("/google-calendar")).json()["connected"] is False
    assert (await act("guest").delete("/google-calendar")).status_code == 204   # 이미 끊긴 상태에서도 같은 결과
    assert (await act("host").patch(f"/calendars/me/bookings/{ids['booking']}/confirm")).status_code == 200
    assert fake_google.events == {}


def test_event_id_uses_only_characters_google_allows():
    value = event_id(123, uuid.UUID("ffffffff-ffff-ffff-ffff-ffffffffffff"))
    assert 5 <= len(value) <= 1024 and set(value) <= set("abcdefghijklmnopqrstuv0123456789")
