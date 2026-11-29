# 고객 등록(강사)·동의(로그인한 본인) API
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.deps import CurrentUser, get_current_user, require_role
from app.db.session import get_session
from app.domains.onboarding.repository import ConsentRepository, CustomerRegistrationRepository
from app.domains.onboarding.schemas import (
    AccountRegistrationCreate,
    AccountRegistrationRead,
    ConsentAgree,
    ConsentStatus,
    CustomerRegistrationCreate,
    CustomerRegistrationRead,
)
from app.domains.users.repository import safe_uuid

router = APIRouter(tags=["Onboarding"])
REGISTRAR_ROLES = {"INSTRUCTOR", "ADMIN"}


@router.post("/users/me/customer-registrations", response_model=CustomerRegistrationRead, status_code=status.HTTP_201_CREATED)
async def register_customer(
    body: CustomerRegistrationCreate,
    session: AsyncSession = Depends(get_session),
    current: CurrentUser = Depends(require_role(REGISTRAR_ROLES)),
):
    """강사·담당자가 고객을 등록한다. 고객은 이 이메일로 앱에서 인증해 처음 로그인한다"""
    return await CustomerRegistrationRepository(session).register(body, safe_uuid(current.id))


@router.get("/users/me/customer-registrations", response_model=list[CustomerRegistrationRead])
async def list_my_pending_registrations(
    session: AsyncSession = Depends(get_session),
    current: CurrentUser = Depends(require_role(REGISTRAR_ROLES)),
):
    """내가 등록했고 고객이 아직 로그인하지 않은 등록"""
    return await CustomerRegistrationRepository(session).list_pending(safe_uuid(current.id))


@router.delete("/users/me/customer-registrations/{registration_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_my_registration(
    registration_id: int,
    session: AsyncSession = Depends(get_session),
    current: CurrentUser = Depends(require_role(REGISTRAR_ROLES)),
):
    await CustomerRegistrationRepository(session).cancel(registration_id, safe_uuid(current.id))


@router.post("/admin/account-registrations", response_model=AccountRegistrationRead, status_code=status.HTTP_201_CREATED)
async def register_account(
    body: AccountRegistrationCreate,
    session: AsyncSession = Depends(get_session),
    admin: CurrentUser = Depends(require_role({"ADMIN"})),
):
    """관리자가 강사를, 최고 관리자가 관리자를 등록한다. 등록된 사람은 이 이메일로 인증해 처음 로그인한다"""
    return await CustomerRegistrationRepository(session).register_account(body, admin)


@router.get("/admin/account-registrations", response_model=list[AccountRegistrationRead])
async def list_pending_accounts(
    session: AsyncSession = Depends(get_session),
    admin: CurrentUser = Depends(require_role({"ADMIN"})),
):
    return await CustomerRegistrationRepository(session).list_pending_accounts()


@router.delete("/admin/account-registrations/{registration_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_account_registration(
    registration_id: int,
    session: AsyncSession = Depends(get_session),
    admin: CurrentUser = Depends(require_role({"ADMIN"})),
):
    await CustomerRegistrationRepository(session).cancel_account(registration_id, admin)


@router.get("/consents/me", response_model=ConsentStatus)
async def my_consent_status(
    session: AsyncSession = Depends(get_session),
    current: CurrentUser = Depends(get_current_user),
):
    return await ConsentRepository(session).status(safe_uuid(current.id))


@router.post("/consents/me", response_model=ConsentStatus)
async def agree_to_documents(
    body: ConsentAgree,
    session: AsyncSession = Depends(get_session),
    current: CurrentUser = Depends(get_current_user),
):
    return await ConsentRepository(session).agree(safe_uuid(current.id), body.documents)
