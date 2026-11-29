"""customer_registrations.role: 강사·관리자도 등록 → 이메일 인증으로 들어온다

고객은 강사가, 강사는 관리자가, 관리자는 최고 관리자가 등록한다. 등록에 "어떤 역할로 만들 계정인지"를 적는다.
1. role 칸 추가 (기본값 CUSTOMER: 이미 있는 등록은 모두 고객)
2. CHECK 제약: CUSTOMER / INSTRUCTOR / ADMIN
downgrade: 제약과 칸을 지운다 (강사·관리자 등록은 구분할 수 없게 되므로 먼저 지운다)

Revision ID: d5e6f8a9b0c1
Revises: c4d5e6f8a9b0
"""
from typing import Sequence, Union

from alembic import op

revision: str = "d5e6f8a9b0c1"
down_revision: Union[str, None] = "c4d5e6f8a9b0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.customer_registrations ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'")
    op.execute(
        "ALTER TABLE public.customer_registrations ADD CONSTRAINT ck_customer_registrations_role "
        "CHECK (role IN ('CUSTOMER', 'INSTRUCTOR', 'ADMIN'))"
    )


def downgrade() -> None:
    op.execute("DELETE FROM public.customer_registrations WHERE role <> 'CUSTOMER'")
    op.execute("ALTER TABLE public.customer_registrations DROP CONSTRAINT ck_customer_registrations_role")
    op.execute("ALTER TABLE public.customer_registrations DROP COLUMN role")
