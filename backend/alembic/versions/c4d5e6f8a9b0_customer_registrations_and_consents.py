"""customer_registrations, user_consents: 강사가 등록한 고객(첫 로그인 전)과 약관·방침 동의 기록

고객이 직접 가입하지 않고 강사·담당자가 등록한다. 고객은 등록된 이메일로 인증해 처음 로그인하고 동의한다.
새 테이블 두 개만 추가한다 (기존 테이블·데이터는 건드리지 않는다). downgrade 는 두 테이블 삭제.

Revision ID: c4d5e6f8a9b0
Revises: b3c4d5e6f8a9
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c4d5e6f8a9b0"
down_revision: Union[str, None] = "b3c4d5e6f8a9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "customer_registrations",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("display_name", sa.String(40), nullable=False),
        sa.Column("phone", sa.String(20), nullable=True),
        sa.Column("birth_date", sa.Date(), nullable=True),
        sa.Column("gender", sa.String(10), nullable=True),
        sa.Column("lesson_purpose", sa.Text(), nullable=True),
        sa.Column("instructor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("guardian_consent", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("claimed_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.UniqueConstraint("email", name="uq_customer_registrations_email"),
    )
    op.create_index("ix_customer_registrations_instructor_id", "customer_registrations", ["instructor_id"])

    op.create_table(
        "user_consents",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("document_key", sa.String(20), nullable=False),
        sa.Column("version", sa.String(20), nullable=False),
        sa.Column("agreed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "document_key", "version", name="uq_user_consents_user_document_version"),
    )
    op.create_index("ix_user_consents_user_id", "user_consents", ["user_id"])

    # 다른 public 테이블과 같이 RLS 켬 (정책 없음 = anon 차단, 백엔드는 소유자라 영향 없음)
    op.execute("ALTER TABLE public.customer_registrations ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_user_consents_user_id", table_name="user_consents")
    op.drop_table("user_consents")
    op.drop_index("ix_customer_registrations_instructor_id", table_name="customer_registrations")
    op.drop_table("customer_registrations")
