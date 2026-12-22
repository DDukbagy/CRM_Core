# 구글 캘린더 연결 요청·응답
from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict


class GoogleCalendarStatus(BaseModel):
    available: bool                      # 서버에 구글 설정이 있는지 (없으면 연결 버튼을 숨긴다)
    connected: bool
    connected_at: Optional[datetime] = None


class GoogleCalendarConnect(BaseModel):
    """동의가 끝난 뒤 돌아올 앱 주소 (허용된 앱 주소여야 한다)"""
    return_to: str

    model_config = ConfigDict(extra="forbid")


class GoogleCalendarConnectUrl(BaseModel):
    url: str
