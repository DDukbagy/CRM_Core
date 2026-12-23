# 구글 캘린더 연결: 사용자가 동의하고 받은 refresh token
from typing import Optional
from uuid import UUID

from pydantic import AwareDatetime
from sqlalchemy import Column, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy_utc import UtcDateTime
from sqlmodel import Field, SQLModel, func


class GoogleCalendarLink(SQLModel, table=True):
    """
    사용자 1명 = 연결 1개 (강사·고객 모두). 연결돼 있으면 확정된 레슨이 그 사람의 구글 캘린더에 올라간다.

    refresh_token 은 암호화해서 저장한다 (SECRET_KEY 로 만든 키, repository 참고).
    일정 id 는 예약 번호와 사용자 id 로 정해지므로(repository.event_id) 일정 목록을 따로 저장하지 않는다.
    """
    __tablename__ = "google_calendar_links"

    # 회원이 삭제되면 연결도 함께 지운다
    user_id: UUID = Field(
        sa_column=Column(PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    )
    refresh_token: str = Field(sa_column=Column(Text, nullable=False), description="암호화된 refresh token")
    created_at: Optional[AwareDatetime] = Field(
        default=None,
        nullable=False,
        sa_type=UtcDateTime,
        sa_column_kwargs={"server_default": func.now()},
    )
