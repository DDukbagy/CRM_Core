# 토스페이먼츠 결제 승인 (https://docs.tosspayments.com/reference#결제-승인)
# 결제창에서 인증이 끝난 결제를 서버가 시크릿 키로 승인해야 실제 결제가 된다.
from __future__ import annotations

import base64
import logging
from typing import Any

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

TOSS_CONFIRM_URL = "https://api.tosspayments.com/v1/payments/confirm"
TOSS_DONE = "DONE"  # 승인된 결제의 status


class TossError(Exception):
    """토스가 거절했거나(code 가 토스 오류 코드) 토스에 닿지 못함(code = NETWORK_ERROR 등)"""

    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message
        self.retryable = retryable  # True 면 결제가 됐는지 알 수 없다 → 실패로 확정하지 않는다


def is_configured() -> bool:
    return settings.TOSS_SECRET_KEY is not None


def _auth_header() -> str:
    secret = settings.TOSS_SECRET_KEY.get_secret_value()  # type: ignore[union-attr]
    return "Basic " + base64.b64encode(f"{secret}:".encode()).decode()


def _error_of(payload: Any) -> tuple[str, str]:
    """오류 응답은 {code, message} 또는 {error: {code, message}} 두 모양이 있다"""
    body = payload if isinstance(payload, dict) else {}
    inner = body.get("error") if isinstance(body.get("error"), dict) else body
    return str(inner.get("code") or "UNKNOWN"), str(inner.get("message") or "결제 승인에 실패했습니다.")


async def confirm_payment(payment_key: str, order_id: str, amount: int) -> dict[str, Any]:
    """결제 승인. 성공하면 토스의 Payment 객체, 실패하면 TossError.

    Idempotency-Key 로 주문번호를 보낸다: 응답을 못 받아 다시 불러도 같은 결제가 두 번 승인되지 않는다.
    """
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                TOSS_CONFIRM_URL,
                json={"paymentKey": payment_key, "orderId": order_id, "amount": amount},
                headers={"Authorization": _auth_header(), "Idempotency-Key": order_id},
            )
    except httpx.HTTPError as exc:
        logger.warning("Toss confirm network error: %s", type(exc).__name__)
        raise TossError("NETWORK_ERROR", "결제 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.", retryable=True) from exc

    try:
        payload = resp.json()
    except ValueError:
        payload = None
    if resp.status_code >= 500:
        logger.warning("Toss confirm server error: status=%s", resp.status_code)
        raise TossError("PROVIDER_ERROR", "결제 서버에 문제가 있습니다. 잠시 후 다시 시도해 주세요.", retryable=True)
    if resp.status_code >= 400 or not isinstance(payload, dict):
        code, message = _error_of(payload)
        logger.warning("Toss confirm rejected: status=%s code=%s", resp.status_code, code)
        raise TossError(code, message)
    return payload
