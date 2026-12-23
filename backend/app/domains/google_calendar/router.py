# 구글 캘린더 연결 API: 상태·연결 시작·구글 콜백·연결 해제
from typing import Optional

from fastapi import APIRouter, Depends, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.deps import CurrentUser, get_current_user
from app.db.session import get_session
from app.domains.google_calendar.repository import GoogleCalendarRepository
from app.domains.google_calendar.schemas import GoogleCalendarConnect, GoogleCalendarConnectUrl, GoogleCalendarStatus

router = APIRouter(prefix="/google-calendar", tags=["GoogleCalendar"])


@router.get("", response_model=GoogleCalendarStatus)
async def get_status(
    session: AsyncSession = Depends(get_session),
    user: CurrentUser = Depends(get_current_user),
):
    """내 구글 캘린더 연결 상태"""
    return await GoogleCalendarRepository(session).status(user)


@router.post("/connect", response_model=GoogleCalendarConnectUrl)
async def start_connect(
    data: GoogleCalendarConnect,
    session: AsyncSession = Depends(get_session),
    user: CurrentUser = Depends(get_current_user),
):
    """연결 시작: 구글 동의 화면 주소를 돌려준다 (앱이 그 주소로 이동한다)"""
    return GoogleCalendarConnectUrl(url=GoogleCalendarRepository(session).consent_url(user, data.return_to))


@router.get("/callback", include_in_schema=False)
async def google_callback(
    state: str,
    code: Optional[str] = None,
    error: Optional[str] = None,
    session: AsyncSession = Depends(get_session),
):
    """구글이 동의 결과를 들고 돌아오는 주소. 로그인 토큰이 없으므로 서명된 state 로 누구인지 확인한다."""
    return RedirectResponse(await GoogleCalendarRepository(session).finish_consent(state, code, error), status_code=303)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect(
    session: AsyncSession = Depends(get_session),
    user: CurrentUser = Depends(get_current_user),
):
    """연결 해제"""
    await GoogleCalendarRepository(session).disconnect(user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
