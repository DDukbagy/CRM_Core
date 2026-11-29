# 고객 등록·동의 모델: 강사가 등록해 둔 고객(첫 로그인 전), 약관·방침 동의 기록
from __future__ import annotations

from datetime import date, datetime
from typing import Optional
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlmodel import Field, SQLModel, func


class CustomerRegistration(SQLModel, table=True):
    """
    등록해 둔 계정. 이 서비스에는 직접 가입하는 절차가 없다: 고객은 강사가, 강사는 관리자가, 관리자는 최고 관리자가 등록한다.
    (테이블 이름은 고객 등록만 있던 때의 것이다. role 로 어떤 계정인지 구분한다)
    - 등록된 사람이 이 이메일로 인증(인증 코드)해 처음 로그인하면, 여기 적힌 정보와 역할로 회원이 만들어진다
    - 고객이면 등록한 강사(instructor_id)가 담당 강사가 된다. 강사·관리자 등록에서는 instructor_id 가 등록한 관리자다
    - 한 번 쓰이면(claimed_at) 다시 쓰이지 않는다
    - 만 14세 미만은 법정대리인의 동의를 받았다는 확인(guardian_consent)이 있어야 등록된다

    promotions 처럼 app/db/models.py 에 등록하지 않는다. 테이블은 c4d5e6f8a9b0 이 만든다.
    """
    __tablename__ = "customer_registrations"
    __table_args__ = (
        UniqueConstraint("email", name="uq_customer_registrations_email"),
        CheckConstraint("role IN ('CUSTOMER', 'INSTRUCTOR', 'ADMIN')", name="ck_customer_registrations_role"),
    )

    id: Optional[int] = Field(default=None, sa_column=Column(Integer, primary_key=True, autoincrement=True))
    email: str = Field(sa_column=Column(String(320), nullable=False))  # 소문자로 저장
    display_name: str = Field(sa_column=Column(String(40), nullable=False))
    phone: Optional[str] = Field(default=None, sa_column=Column(String(20), nullable=True))
    birth_date: Optional[date] = Field(default=None, sa_column=Column(Date, nullable=True))
    gender: Optional[str] = Field(default=None, sa_column=Column(String(10), nullable=True))
    lesson_purpose: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))
    instructor_id: UUID = Field(
        sa_column=Column(PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    )
    role: str = Field(default="CUSTOMER", sa_column=Column(String(20), nullable=False, server_default="CUSTOMER"))
    guardian_consent: bool = Field(default=False, sa_column=Column(Boolean, nullable=False, server_default="false"))
    created_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    )
    claimed_at: Optional[datetime] = Field(default=None, sa_column=Column(DateTime(timezone=True), nullable=True))
    claimed_user_id: Optional[UUID] = Field(
        default=None,
        sa_column=Column(PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
    )


class UserConsent(SQLModel, table=True):
    """약관·개인정보처리방침 동의 기록: 누가, 어느 문서의 어느 버전에, 언제 동의했는지 (문서가 바뀌면 다시 받는다)"""
    __tablename__ = "user_consents"
    __table_args__ = (UniqueConstraint("user_id", "document_key", "version", name="uq_user_consents_user_document_version"),)

    id: Optional[int] = Field(default=None, sa_column=Column(Integer, primary_key=True, autoincrement=True))
    user_id: UUID = Field(
        sa_column=Column(PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    )
    document_key: str = Field(sa_column=Column(String(20), nullable=False))  # terms / privacy
    version: str = Field(sa_column=Column(String(20), nullable=False))
    agreed_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    )
