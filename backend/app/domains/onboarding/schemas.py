# 고객 등록·동의 스키마
from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator


class CustomerRegistrationCreate(BaseModel):
    """강사·담당자가 고객을 등록할 때 입력"""
    email: EmailStr
    display_name: str = Field(min_length=1, max_length=40)
    phone: Optional[str] = Field(default=None, max_length=20)
    birth_date: Optional[date] = None
    gender: Optional[Literal["MALE", "FEMALE", "OTHER"]] = None
    lesson_purpose: Optional[str] = Field(default=None, max_length=500)
    guardian_consent: bool = False  # 만 14세 미만이면 법정대리인의 동의를 받았다는 확인 (필수)

    model_config = {"extra": "forbid"}

    @field_validator("display_name")
    @classmethod
    def _name_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("이름을 입력하세요.")
        return v.strip()


class AccountRegistrationCreate(BaseModel):
    """관리자가 강사를, 최고 관리자가 관리자를 등록할 때 입력"""
    email: EmailStr
    display_name: str = Field(min_length=1, max_length=40)
    phone: Optional[str] = Field(default=None, max_length=20)
    role: Literal["INSTRUCTOR", "ADMIN"]

    model_config = {"extra": "forbid"}

    @field_validator("display_name")
    @classmethod
    def _name_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("이름을 입력하세요.")
        return v.strip()


class AccountRegistrationRead(BaseModel):
    """강사·관리자 등록 (첫 로그인을 기다리는 중)"""
    id: int
    email: str
    display_name: str
    role: str
    created_at: Optional[datetime] = None


class CustomerRegistrationRead(BaseModel):
    """등록 결과. LINKED = 이미 계정이 있는 고객을 담당 고객으로 연결함, PENDING = 고객의 첫 로그인을 기다리는 중"""
    status: Literal["LINKED", "PENDING"]
    id: Optional[int] = None        # PENDING 일 때 등록 번호 (취소할 때 쓴다)
    email: str
    display_name: str
    created_at: Optional[datetime] = None


class ConsentDocument(BaseModel):
    key: str
    title: str
    version: str
    agreed: bool   # 지금 버전에 동의했는지


class ConsentStatus(BaseModel):
    """동의가 필요한 문서와 현재 상태. all_agreed 가 false 면 앱은 동의 화면부터 보여 준다"""
    all_agreed: bool
    documents: list[ConsentDocument]


class ConsentAgree(BaseModel):
    """동의하는 문서와 화면에서 본 버전. 그사이 문서가 바뀌었으면(버전 다름) 거부된다"""
    documents: dict[str, str]   # {"terms": "0.1", "privacy": "0.1"}

    model_config = {"extra": "forbid"}
