# 고객 등록·동의 저장소
from datetime import date, datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.deps import CurrentUser, is_super_admin
from app.core.clock import today_kst
from app.core.logging import log_event
from app.domains.legal.repository import KEYS as LEGAL_KEYS, LegalRepository
from app.domains.onboarding.models import CustomerRegistration, UserConsent
from app.domains.onboarding.schemas import (
    AccountRegistrationCreate,
    AccountRegistrationRead,
    ConsentDocument,
    ConsentStatus,
    CustomerRegistrationCreate,
    CustomerRegistrationRead,
)
from app.domains.users.models import User

GUARDIAN_AGE = 14  # 만 14세 미만은 법정대리인의 동의가 필요하다


def age_on(birth: date, today: date) -> int:
    """만 나이"""
    return today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))


def _normalize(email: str) -> str:
    return email.strip().lower()


class CustomerRegistrationRepository:
    """강사·담당자가 고객을 등록한다. 고객은 그 이메일로 처음 로그인할 때 회원이 된다 (claim)"""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def register(self, data: CustomerRegistrationCreate, instructor_id: UUID) -> CustomerRegistrationRead:
        """이미 계정이 있는 고객이면 담당 고객으로 연결하고(LINKED), 없으면 등록해 둔다(PENDING)

        - 만 14세 미만인데 법정대리인 동의 확인이 없으면 400
        - 다른 강사의 담당 고객이거나 다른 강사가 이미 등록해 둔 이메일이면 409
        """
        email = _normalize(str(data.email))
        if data.birth_date and age_on(data.birth_date, today_kst()) < GUARDIAN_AGE and not data.guardian_consent:
            raise HTTPException(status_code=400, detail="만 14세 미만 고객은 법정대리인의 동의를 받아야 등록할 수 있습니다.")

        existing = (await self.session.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if existing is not None:
            if (existing.role or "").upper() != "CUSTOMER":
                raise HTTPException(status_code=400, detail="고객 계정이 아닙니다.")
            if existing.manager_id and existing.manager_id != instructor_id:
                raise HTTPException(status_code=409, detail="이미 담당 강사가 있는 고객입니다.")
            if existing.manager_id != instructor_id:
                existing.manager_id = instructor_id
                self.session.add(existing)
                await self.session.commit()
            log_event("customer.linked", actor_id=str(instructor_id), customer_id=str(existing.id))
            return CustomerRegistrationRead(status="LINKED", email=email, display_name=existing.display_name)

        row = CustomerRegistration(
            email=email, display_name=data.display_name, phone=data.phone, birth_date=data.birth_date,
            gender=data.gender, lesson_purpose=data.lesson_purpose, instructor_id=instructor_id,
            guardian_consent=data.guardian_consent,
        )
        self.session.add(row)
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            raise HTTPException(status_code=409, detail="이미 등록된 이메일입니다.")
        await self.session.refresh(row)
        log_event("customer.registered", actor_id=str(instructor_id), registration_id=row.id)
        return CustomerRegistrationRead(
            status="PENDING", id=row.id, email=row.email, display_name=row.display_name, created_at=row.created_at
        )

    async def list_pending(self, instructor_id: UUID) -> list[CustomerRegistrationRead]:
        rows = (await self.session.execute(
            select(CustomerRegistration)
            .where(
                CustomerRegistration.instructor_id == instructor_id,
                CustomerRegistration.role == "CUSTOMER",
                CustomerRegistration.claimed_at.is_(None),
            )
            .order_by(CustomerRegistration.created_at.desc())
        )).scalars().all()
        return [
            CustomerRegistrationRead(status="PENDING", id=r.id, email=r.email, display_name=r.display_name, created_at=r.created_at)
            for r in rows
        ]

    async def cancel(self, registration_id: int, instructor_id: UUID) -> None:
        """아직 쓰이지 않은 내 등록만 지운다. 남의 것·없는 것·이미 쓰인 것은 모두 404"""
        row = await self.session.get(CustomerRegistration, registration_id)
        if not row or row.instructor_id != instructor_id or row.claimed_at is not None or row.role != "CUSTOMER":
            raise HTTPException(status_code=404, detail="등록을 찾을 수 없습니다.")
        await self.session.delete(row)
        await self.session.commit()

    # 강사·관리자 등록 (관리자 화면)

    async def register_account(self, data: AccountRegistrationCreate, registrar: CurrentUser) -> AccountRegistrationRead:
        """강사는 관리자가, 관리자는 최고 관리자만 등록한다 (누가 부를 수 있는지의 1차 확인은 router: 관리자)

        이미 계정이 있거나 이미 등록해 둔 이메일이면 409. 등록된 사람은 이 이메일로 인증해 처음 로그인할 때 그 역할의 회원이 된다.
        """
        if data.role == "ADMIN" and not is_super_admin(registrar):
            raise HTTPException(status_code=403, detail="관리자는 최고 관리자만 등록할 수 있습니다.")
        email = _normalize(str(data.email))
        if (await self.session.execute(select(User.id).where(User.email == email))).scalar_one_or_none() is not None:
            raise HTTPException(status_code=409, detail="이미 계정이 있는 이메일입니다.")
        row = CustomerRegistration(
            email=email, display_name=data.display_name, phone=data.phone, role=data.role,
            instructor_id=UUID(str(registrar.id)),
        )
        self.session.add(row)
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            raise HTTPException(status_code=409, detail="이미 등록된 이메일입니다.")
        await self.session.refresh(row)
        log_event("account.registered", actor_id=str(registrar.id), registration_id=row.id, role=row.role)
        return AccountRegistrationRead(id=row.id, email=row.email, display_name=row.display_name, role=row.role, created_at=row.created_at)

    async def list_pending_accounts(self) -> list[AccountRegistrationRead]:
        rows = (await self.session.execute(
            select(CustomerRegistration)
            .where(CustomerRegistration.role != "CUSTOMER", CustomerRegistration.claimed_at.is_(None))
            .order_by(CustomerRegistration.created_at.desc())
        )).scalars().all()
        return [
            AccountRegistrationRead(id=r.id, email=r.email, display_name=r.display_name, role=r.role, created_at=r.created_at)
            for r in rows
        ]

    async def cancel_account(self, registration_id: int, registrar: CurrentUser) -> None:
        """아직 쓰이지 않은 강사·관리자 등록을 지운다. 관리자 등록은 최고 관리자만 지울 수 있다"""
        row = await self.session.get(CustomerRegistration, registration_id)
        if not row or row.role == "CUSTOMER" or row.claimed_at is not None:
            raise HTTPException(status_code=404, detail="등록을 찾을 수 없습니다.")
        if row.role == "ADMIN" and not is_super_admin(registrar):
            raise HTTPException(status_code=403, detail="관리자 등록은 최고 관리자만 취소할 수 있습니다.")
        await self.session.delete(row)
        await self.session.commit()

    # 첫 로그인

    async def claim(self, email: Optional[str]) -> Optional[CustomerRegistration]:
        """이 이메일의 등록을 한 번만 가져간다 (commit 은 호출한 쪽에서). 없거나 이미 쓰였으면 None

        조건부 UPDATE 라서 같은 이메일의 첫 로그인이 동시에 와도 한 쪽만 가져간다.
        누가 가져갔는지는 회원 행이 생긴 뒤 bind 로 적는다 (회원 행이 먼저 있어야 참조할 수 있다).
        """
        if not email:
            return None
        res = await self.session.execute(
            update(CustomerRegistration)
            .where(CustomerRegistration.email == _normalize(email), CustomerRegistration.claimed_at.is_(None))
            .values(claimed_at=datetime.now(timezone.utc))
            .returning(CustomerRegistration.id)
            .execution_options(synchronize_session=False)
        )
        row_id = res.scalar_one_or_none()
        return await self.session.get(CustomerRegistration, row_id) if row_id is not None else None


    async def bind(self, registration_id: int, user_id: UUID) -> None:
        """가져간 등록에 만들어진 회원을 적는다 (commit 은 호출한 쪽에서)"""
        await self.session.execute(
            update(CustomerRegistration)
            .where(CustomerRegistration.id == registration_id)
            .values(claimed_user_id=user_id)
            .execution_options(synchronize_session=False)
        )


class ConsentRepository:
    """약관·개인정보처리방침 동의. 필요한 문서와 버전은 legal 도메인의 현재 문서에서 온다"""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def status(self, user_id: UUID) -> ConsentStatus:
        agreed = set((await self.session.execute(
            select(UserConsent.document_key, UserConsent.version).where(UserConsent.user_id == user_id)
        )).all())
        documents = [
            ConsentDocument(key=d.key, title=d.title, version=d.version, agreed=(d.key, d.version) in agreed)
            for d in LegalRepository().list()
        ]
        return ConsentStatus(all_agreed=all(d.agreed for d in documents), documents=documents)

    async def agree(self, user_id: UUID, documents: dict[str, str]) -> ConsentStatus:
        """보낸 문서에 동의한다. 화면에서 본 버전이 지금 버전과 다르면 409 (바뀐 문서를 다시 보여 줘야 한다)"""
        current = {d.key: d.version for d in LegalRepository().list()}
        for key, version in documents.items():
            if key not in LEGAL_KEYS:
                raise HTTPException(status_code=400, detail="알 수 없는 문서입니다.")
            if current[key] != version:
                raise HTTPException(status_code=409, detail="문서가 바뀌었습니다. 다시 확인한 뒤 동의해 주세요.")
        for key, version in documents.items():
            await self.session.execute(
                pg_insert(UserConsent)
                .values(user_id=user_id, document_key=key, version=version)
                .on_conflict_do_nothing(constraint="uq_user_consents_user_document_version")
            )
        await self.session.commit()
        log_event("consent.agreed", actor_id=str(user_id), documents=documents)
        return await self.status(user_id)
