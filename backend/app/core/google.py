# 구글 OAuth + Calendar API 호출 (https://developers.google.com/identity/protocols/oauth2/web-server,
# https://developers.google.com/calendar/api/v3/reference/events)
# 여기는 HTTP 호출만 한다. 누구의 어떤 예약을 올릴지는 google_calendar 도메인이 정한다.
from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlencode

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
# 일정을 만들고 지우는 권한만 요청한다 (캘린더 목록·설정은 보지 않는다)
SCOPE = "https://www.googleapis.com/auth/calendar.events"
TIMEOUT = 10.0


class GoogleError(Exception):
    def __init__(self, code: str, status: int = 0):
        super().__init__(code)
        self.code = code      # 구글 오류 코드 (invalid_grant 등) 또는 NETWORK_ERROR
        self.status = status


def is_configured() -> bool:
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET and settings.GOOGLE_REDIRECT_URI)


def consent_url(state: str) -> str:
    """동의 화면 주소. access_type=offline + prompt=consent 여야 refresh token 을 매번 받는다."""
    return AUTH_URL + "?" + urlencode({
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": SCOPE,
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
    })


async def _request(method: str, url: str, **kwargs: Any) -> httpx.Response:
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            return await client.request(method, url, **kwargs)
    except httpx.HTTPError as exc:
        raise GoogleError("NETWORK_ERROR") from exc


async def _token(form: dict[str, str]) -> dict[str, Any]:
    resp = await _request("POST", TOKEN_URL, data={
        **form,
        "client_id": settings.GOOGLE_CLIENT_ID,
        "client_secret": settings.GOOGLE_CLIENT_SECRET.get_secret_value(),  # type: ignore[union-attr]
    })
    try:
        body = resp.json()
    except ValueError:
        body = {}
    if resp.status_code >= 400 or "access_token" not in body:
        raise GoogleError(str(body.get("error") or "token_error"), resp.status_code)
    return body


async def exchange_code(code: str) -> dict[str, Any]:
    """동의 화면이 돌려준 code → {access_token, refresh_token, ...}"""
    return await _token({"code": code, "grant_type": "authorization_code", "redirect_uri": settings.GOOGLE_REDIRECT_URI or ""})


async def refresh_access_token(refresh_token: str) -> str:
    """refresh token → access token. 사용자가 연결을 끊었으면 GoogleError("invalid_grant")"""
    return (await _token({"refresh_token": refresh_token, "grant_type": "refresh_token"}))["access_token"]


async def revoke(token: str) -> None:
    """연결 해제 (실패해도 넘어간다: 우리 쪽 기록은 어차피 지운다)"""
    try:
        await _request("POST", REVOKE_URL, params={"token": token})
    except GoogleError:
        logger.warning("Google revoke failed")


async def upsert_event(access_token: str, event: dict[str, Any]) -> None:
    """일정 만들기. 같은 id 의 일정이 이미 있으면(409) 내용을 덮어쓴다 (지웠던 일정도 되살아난다)."""
    headers = {"Authorization": f"Bearer {access_token}"}
    resp = await _request("POST", EVENTS_URL, json=event, headers=headers)
    if resp.status_code == 409:
        resp = await _request("PUT", f"{EVENTS_URL}/{event['id']}", json=event, headers=headers)
    if resp.status_code >= 400:
        raise GoogleError("event_error", resp.status_code)


async def delete_event(access_token: str, event_id: str) -> None:
    """일정 지우기. 이미 없으면(404·410) 성공으로 본다."""
    resp = await _request("DELETE", f"{EVENTS_URL}/{event_id}", headers={"Authorization": f"Bearer {access_token}"})
    if resp.status_code >= 400 and resp.status_code not in (404, 410):
        raise GoogleError("event_error", resp.status_code)
