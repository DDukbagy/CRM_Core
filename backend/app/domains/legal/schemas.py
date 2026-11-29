# 약관·개인정보처리방침 응답. 본문은 화면이 그대로 그릴 수 있게 구역(제목)과 블록(문단·목록·표)으로 나눠 준다
from typing import Literal, Optional

from pydantic import BaseModel


class LegalBlock(BaseModel):
    type: Literal["paragraph", "list", "table"]
    text: Optional[str] = None             # paragraph
    items: Optional[list[str]] = None      # list
    header: Optional[list[str]] = None     # table 의 첫 줄
    rows: Optional[list[list[str]]] = None  # table 의 나머지 줄


class LegalSection(BaseModel):
    heading: Optional[str] = None  # 맨 앞의 머리글에는 제목이 없다
    blocks: list[LegalBlock]


class LegalDocumentSummary(BaseModel):
    key: str                # terms / privacy
    title: str
    version: str
    effective_date: str     # 시행일 (정해지기 전에는 자리 표시)
    is_draft: bool          # 운영자 정보가 아직 채워지지 않은 초안


class LegalDocument(LegalDocumentSummary):
    sections: list[LegalSection]
