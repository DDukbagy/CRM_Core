"""payments: 앱 결제(토스페이먼츠) 주문 정보

앱에서 결제하면 결제 대기 기록을 먼저 만들고, 토스가 승인하면 완료로 바꾸며 수강권을 발급한다.
1. order_id: 우리가 만들어 토스에 넘기는 주문번호 (같은 주문이 두 번 생기지 않게 UNIQUE)
2. pass_type_id: 이 결제로 사려는 수강권 상품 (상품이 지워져도 결제 기록은 남도록 FK 없음)
둘 다 NULL 허용: 강사가 손으로 적은 기존 결제 기록에는 값이 없다.
init 마이그레이션이 지금 모델로 테이블을 만들기 때문에, 새 DB 에서는 이미 있을 수 있어 IF NOT EXISTS 로 만든다.
downgrade: 두 칸을 지운다 (주문번호와 상품 연결만 사라지고 결제 기록은 남는다)

Revision ID: e6f8a9b0c1d2
Revises: d5e6f8a9b0c1
"""
from typing import Sequence, Union

from alembic import op

revision: str = "e6f8a9b0c1d2"
down_revision: Union[str, None] = "d5e6f8a9b0c1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS pass_type_id INTEGER")
    op.execute("ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS order_id VARCHAR(64)")
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_order_id_key') THEN
                ALTER TABLE public.payments ADD CONSTRAINT payments_order_id_key UNIQUE (order_id);
            END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_order_id_key")
    op.execute("ALTER TABLE public.payments DROP COLUMN IF EXISTS order_id")
    op.execute("ALTER TABLE public.payments DROP COLUMN IF EXISTS pass_type_id")
