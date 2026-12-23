"""google_calendar_links: 구글 캘린더 연결 (사용자별 refresh token)

강사·고객이 구글 캘린더를 연결하면 확정된 레슨이 그 사람의 캘린더에 올라간다.
- user_id: 기본 키 (한 사람당 연결 1개). 회원이 삭제되면 함께 지운다 (CASCADE)
- refresh_token: 암호화해서 저장
init 마이그레이션이 지금 모델로 테이블을 만들기 때문에, 새 DB 에서는 이미 있을 수 있어 IF NOT EXISTS 로 만든다.
downgrade: 테이블을 지운다 (연결 정보만 사라진다. 구글 캘린더에 이미 올라간 일정은 그대로)

Revision ID: a1c3e5f7b9d2
Revises: e6f8a9b0c1d2
"""
from typing import Sequence, Union

from alembic import op

revision: str = "a1c3e5f7b9d2"
down_revision: Union[str, None] = "e6f8a9b0c1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS public.google_calendar_links (
            user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
            refresh_token TEXT NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )
    # 다른 테이블처럼 RLS 를 켠다: 백엔드(소유자 연결)만 읽고, Supabase 공개 API 로는 보이지 않는다
    op.execute("ALTER TABLE public.google_calendar_links ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.google_calendar_links")
