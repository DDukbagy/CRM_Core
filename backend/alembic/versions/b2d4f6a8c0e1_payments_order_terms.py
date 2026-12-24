"""payments: 주문할 때의 수강권 내용(횟수·시간)

결제창이 열려 있는 동안 강사가 상품의 횟수나 시간을 고치면, 고객은 주문할 때의 가격을 내고 바뀐 내용의 수강권을 받았다.
주문할 때의 내용을 주문에 적어 두고, 승인되면 그 값으로 수강권을 발급한다.
1. order_session_count: 주문할 때 상품의 총 횟수
2. order_duration_hours: 주문할 때 상품의 1회 시간
둘 다 NULL 허용: 강사가 손으로 적은 결제 기록과 이 칸이 생기기 전의 주문에는 값이 없다.
init 마이그레이션이 지금 모델로 테이블을 만들기 때문에, 새 DB 에서는 이미 있을 수 있어 IF NOT EXISTS 로 만든다.
downgrade: 두 칸을 지운다 (결제 기록과 이미 발급된 수강권은 그대로 남는다)

Revision ID: b2d4f6a8c0e1
Revises: a1c3e5f7b9d2
"""
from typing import Sequence, Union

from alembic import op

revision: str = "b2d4f6a8c0e1"
down_revision: Union[str, None] = "a1c3e5f7b9d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS order_session_count SMALLINT")
    op.execute("ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS order_duration_hours SMALLINT")


def downgrade() -> None:
    op.execute("ALTER TABLE public.payments DROP COLUMN IF EXISTS order_duration_hours")
    op.execute("ALTER TABLE public.payments DROP COLUMN IF EXISTS order_session_count")
