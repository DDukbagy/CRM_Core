# 결제 저장소: 수동 결제 등록, 역할별 목록, 보존 기간, 상태 변경
from typing import Optional
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import and_, delete, func, not_, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from app.core import toss
from app.core.auth.deps import CurrentUser
from app.core.logging import log_event
from app.core.retention import RECORD_RETENTION_YEARS, retention_cutoff
from app.domains.passes.repository import PassRepository
from app.domains.payment.models import Payment
from app.domains.payment.schemas import PaymentCreate, TossConfirm, TossOrderRead
from app.domains.promotions.repository import PromotionRepository
from app.domains.users.models import User

VALID_METHODS = {"TOSS", "KAKAO", "NAVER", "CASH", "TRANSFER"}
VALID_STATUSES = {"COMPLETED", "FAILED", "REFUNDED"}

# 결제 기록 보존 기간 (app/core/retention.py)
PAYMENT_RETENTION_YEARS = RECORD_RETENTION_YEARS

# 결제창만 열고 승인을 요청한 적이 없는 앱 주문 (paymentKey 를 받은 적이 없다 = 돈이 나갈 수 없었다).
# 거래 기록이 아니므로 보존 대상에서 빼고, 회원을 삭제할 때 함께 지운다
UNPAID_ORDER = and_(Payment.order_id.is_not(None), Payment.pg_payment_id.is_(None), Payment.status.in_(("PENDING", "FAILED")))


class PaymentRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    # 결제 기록: 강사는 본인 담당 고객과 본인이 발급한 수강권에만 연결 가능. 수동 입력은 즉시 COMPLETED
    async def create(self, data: PaymentCreate, user: CurrentUser) -> Payment:
        if data.method not in VALID_METHODS:
            raise HTTPException(status_code=400, detail=f"유효하지 않은 결제 수단입니다. 허용: {sorted(VALID_METHODS)}")

        if data.amount <= 0:
            raise HTTPException(status_code=400, detail="결제 금액은 0원보다 커야 합니다.")

        user_id = UUID(str(user.id))

        customer = (await self.session.execute(select(User).where(User.id == data.customer_id))).scalar_one_or_none()
        if not customer:
            raise HTTPException(status_code=404, detail="고객을 찾을 수 없습니다.")

        if user.role == "INSTRUCTOR" and customer.manager_id != user_id:
            raise HTTPException(status_code=403, detail="본인이 담당하는 고객의 결제만 등록할 수 있습니다.")

        if data.customer_pass_id is not None:
            await PassRepository(self.session).ensure_linkable_to_payment(
                data.customer_pass_id, data.customer_id, user_id if user.role == "INSTRUCTOR" else None
            )

        payment = Payment(
            customer_id=data.customer_id,
            customer_pass_id=data.customer_pass_id,
            amount=data.amount,
            method=data.method,
            status="COMPLETED",
            pg_payment_id=data.pg_payment_id,
        )
        self.session.add(payment)
        await self.session.commit()
        await self.session.refresh(payment)
        log_event("payment.created", payment_id=str(payment.id), actor_id=str(user.id), customer_id=str(payment.customer_id),
                  customer_pass_id=payment.customer_pass_id, amount=payment.amount, method=payment.method)
        return payment

    # 앱 결제 (토스페이먼츠): 주문 만들기 → 결제창 → 승인

    async def create_toss_order(self, pass_type_id: int, user: CurrentUser) -> TossOrderRead:
        """결제 대기(PENDING) 기록을 만들고 결제창에 넘길 값을 돌려준다.

        금액은 서버가 정한다 (정가 또는 진행 중인 할인가). 승인 때 이 금액과 다르면 거절한다.
        상품의 횟수·시간도 함께 적어 둔다: 결제창이 열려 있는 동안 상품이 고쳐져도 주문한 내용으로 발급한다.
        """
        if not toss.is_configured():
            raise HTTPException(status_code=503, detail="결제가 설정되지 않았습니다.")
        customer = await self.session.get(User, UUID(str(user.id)))
        if not customer:
            raise HTTPException(status_code=404, detail="고객을 찾을 수 없습니다.")
        pt = await PassRepository(self.session).get_purchasable_type(pass_type_id, customer)
        amount = await PromotionRepository(self.session).price_for(pt)
        if not amount or amount <= 0:
            raise HTTPException(status_code=400, detail="가격이 정해지지 않은 수강권 상품입니다. 강사에게 문의해 주세요.")

        payment = Payment(
            customer_id=customer.id, pass_type_id=pt.id, order_id=f"crm-{uuid4().hex}",
            order_session_count=pt.session_count, order_duration_hours=pt.duration_hours,
            amount=amount, method="TOSS", status="PENDING",
        )
        self.session.add(payment)
        await self.session.commit()
        await self.session.refresh(payment)
        log_event("payment.order_created", payment_id=str(payment.id), actor_id=str(user.id), pass_type_id=pt.id, amount=amount)
        return TossOrderRead(order_id=payment.order_id, order_name=pt.name, amount=amount, customer_key=str(customer.id))

    async def confirm_toss(self, data: TossConfirm, user: CurrentUser) -> Payment:
        """토스에 승인을 요청하고, 승인되면 결제 완료 + 수강권 발급을 한 트랜잭션으로 저장한다.

        - 주문 행을 잠근 채 승인한다: 같은 주문의 승인 요청이 겹쳐도 수강권은 한 번만 발급된다
        - 이미 완료된 주문은 그대로 돌려준다 (성공 화면 새로고침)
        - 상품이 그사이 없어졌으면 토스를 부르기 전에 끝낸다 (결제되지 않는다)
        - 토스를 부르기 전에 paymentKey 를 먼저 저장한다: 이때부터 이 주문은 "승인 요청 중"이고,
          상품 삭제가 막히며(PassRepository.delete_type) 결과를 못 받아도 거래 기록으로 남는다
        - 토스가 거절하면 FAILED. 토스에 닿지 못한 경우는 결제 여부를 모르므로 PENDING 으로 둔다
        """
        if not toss.is_configured():
            raise HTTPException(status_code=503, detail="결제가 설정되지 않았습니다.")
        payment = await self._lock_open_order(data.order_id, user)
        if payment.status == "COMPLETED":
            return payment
        if data.amount != payment.amount:
            raise HTTPException(status_code=400, detail="결제 금액이 주문과 다릅니다.")
        if payment.pg_payment_id is not None and payment.pg_payment_id != data.payment_key:
            raise HTTPException(status_code=409, detail="이미 다른 결제로 승인을 요청한 주문입니다. 다시 결제해 주세요.")

        passes = PassRepository(self.session)
        if payment.pg_payment_id is None:
            if not await passes.lock_type_for_payment(payment.pass_type_id):
                payment.status = "FAILED"
                self.session.add(payment)
                await self.session.commit()
                log_event("payment.failed", payment_id=str(payment.id), actor_id=str(user.id), code="PASS_TYPE_GONE")
                raise HTTPException(status_code=409, detail="수강권 상품이 없어져 결제하지 않았습니다. 강사에게 문의해 주세요.")
            payment.pg_payment_id = data.payment_key
            self.session.add(payment)
            await self.session.commit()   # 잠금이 풀린다 → 다시 잠그고 그사이 끝난 주문인지 본다
            payment = await self._lock_open_order(data.order_id, user)
            if payment.status == "COMPLETED":
                return payment

        try:
            result = await toss.confirm_payment(data.payment_key, payment.order_id, payment.amount)
        except toss.TossError as exc:
            if exc.retryable:
                raise HTTPException(status_code=502, detail=exc.message)
            payment.status = "FAILED"
            self.session.add(payment)
            await self.session.commit()
            log_event("payment.failed", payment_id=str(payment.id), actor_id=str(user.id), code=exc.code)
            raise HTTPException(status_code=400, detail={"error": exc.code, "message": exc.message})
        if result.get("status") != toss.TOSS_DONE or result.get("totalAmount") != payment.amount:
            # 승인은 됐는데 우리가 기대한 결제가 아니다: 사람이 확인해야 하므로 수강권을 내주지 않는다
            log_event("payment.unexpected_result", payment_id=str(payment.id), actor_id=str(user.id),
                      status=str(result.get("status")), total=result.get("totalAmount"))
            raise HTTPException(status_code=502, detail="결제 결과를 확인하지 못했습니다. 강사에게 문의해 주세요.")

        customer_pass = await passes.issue_for_payment(
            payment.pass_type_id, payment.customer_id, payment.amount,
            session_count=payment.order_session_count, duration_hours=payment.order_duration_hours,
        )
        payment.status = "COMPLETED"
        payment.pg_payment_id = data.payment_key
        payment.customer_pass_id = customer_pass.id
        self.session.add(payment)
        await self.session.commit()
        await self.session.refresh(payment)
        log_event("payment.created", payment_id=str(payment.id), actor_id=str(user.id), customer_id=str(payment.customer_id),
                  customer_pass_id=payment.customer_pass_id, amount=payment.amount, method=payment.method)
        return payment

    async def _lock_open_order(self, order_id: str, user: CurrentUser) -> Payment:
        """본인 주문 행을 잠그고 지금 값으로 읽는다. 완료(COMPLETED)·대기(PENDING)만 돌려준다"""
        payment = (await self.session.execute(
            select(Payment)
            .where(Payment.order_id == order_id, Payment.customer_id == UUID(str(user.id)))
            .with_for_update()
            .execution_options(populate_existing=True)
        )).scalar_one_or_none()
        if not payment:
            raise HTTPException(status_code=404, detail="주문을 찾을 수 없습니다.")
        if payment.status not in ("COMPLETED", "PENDING"):
            raise HTTPException(status_code=409, detail="이미 실패 처리된 주문입니다. 다시 결제해 주세요.")
        return payment

    # 역할별 목록: 고객은 본인 결제, 강사는 담당 고객(manager_id) 결제, 관리자는 전체
    async def list_for_user(self, user: CurrentUser, customer_id: Optional[UUID] = None) -> list[Payment]:
        user_id = UUID(str(user.id))
        stmt = select(Payment)

        if user.role == "CUSTOMER":
            stmt = stmt.where(Payment.customer_id == user_id)
        else:
            if user.role == "INSTRUCTOR":
                stmt = stmt.where(Payment.customer_id.in_(select(User.id).where(User.manager_id == user_id)))
            if customer_id:
                stmt = stmt.where(Payment.customer_id == customer_id)

        stmt = stmt.order_by(Payment.created_at.desc())
        return list((await self.session.execute(stmt)).scalars().all())

    async def list_for_instructor(self, instructor_id: UUID) -> list[Payment]:
        """담당 고객들의 결제 (강사 매출 대시보드용)"""
        res = await self.session.execute(
            select(Payment).where(Payment.customer_id.in_(select(User.id).where(User.manager_id == instructor_id)))
        )
        return list(res.scalars().all())

    # 보존 기간 (회원 삭제 시 users 도메인이 호출)

    async def count_retained_for_customer(self, customer_id: UUID) -> int:
        """보존 기간이 아직 끝나지 않은 결제 수 (결제창만 열고 승인을 요청하지 않은 주문은 거래 기록이 아니다)"""
        return (
            await self.session.execute(
                select(func.count()).select_from(Payment).where(
                    Payment.customer_id == customer_id, Payment.created_at > retention_cutoff(), not_(UNPAID_ORDER)
                )
            )
        ).scalar_one()

    async def delete_expired_for_customer(self, customer_id: UUID) -> None:
        """보존 기간이 끝난 결제 기록과 승인을 요청하지 않은 주문 삭제 (commit 은 호출한 쪽에서)"""
        await self.session.execute(
            delete(Payment).where(
                Payment.customer_id == customer_id, or_(Payment.created_at <= retention_cutoff(), UNPAID_ORDER)
            )
        )

    # 관리자 수동 상태 변경 (PG 웹훅 연동 전)
    async def update_status(self, payment_id: UUID, status: str, actor: CurrentUser) -> Payment:
        if status not in VALID_STATUSES:
            raise HTTPException(status_code=400, detail=f"결제 상태 값이 올바르지 않습니다. 가능한 값: {VALID_STATUSES}")

        payment = (await self.session.execute(select(Payment).where(Payment.id == payment_id))).scalar_one_or_none()
        if not payment:
            raise HTTPException(status_code=404, detail="결제 내역을 찾을 수 없습니다.")

        previous = payment.status
        payment.status = status
        self.session.add(payment)
        await self.session.commit()
        await self.session.refresh(payment)
        log_event("payment.status_changed", payment_id=str(payment.id), actor_id=str(actor.id), previous=previous, status=payment.status)
        return payment
