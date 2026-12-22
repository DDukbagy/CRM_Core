# 결제 요청·응답 스키마
from __future__ import annotations

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class PaymentCreate(BaseModel):
    customer_id: UUID
    customer_pass_id: Optional[int] = None   # 이 결제로 산 수강권 (선택)
    amount: int                    # 원 단위
    method: str                    # TOSS | KAKAO | NAVER | CASH | TRANSFER
    pg_payment_id: Optional[str] = None

    model_config = ConfigDict(extra="forbid")


class PaymentRead(BaseModel):
    id: UUID
    customer_id: UUID
    customer_pass_id: Optional[int] = None
    amount: int
    method: str
    status: str
    pg_payment_id: Optional[str] = None
    pass_type_id: Optional[int] = None
    order_id: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TossOrderCreate(BaseModel):
    """앱 결제 시작: 살 수강권 상품만 보낸다 (금액은 서버가 정한다)"""
    pass_type_id: int

    model_config = ConfigDict(extra="forbid")


class TossOrderRead(BaseModel):
    """결제창을 띄울 때 필요한 값"""
    order_id: str
    order_name: str
    amount: int
    customer_key: str


class TossConfirm(BaseModel):
    """결제창이 성공 주소로 돌려준 값 그대로"""
    payment_key: str
    order_id: str
    amount: int

    model_config = ConfigDict(extra="forbid")


class PaymentStatusUpdate(BaseModel):
    status: str  # COMPLETED | FAILED | REFUNDED

    model_config = ConfigDict(extra="forbid")
