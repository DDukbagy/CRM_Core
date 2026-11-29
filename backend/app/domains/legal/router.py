# 약관·개인정보처리방침 API: 로그인 없이 읽는다 (로그인 화면과 앱 스토어 심사용 공개 페이지에서 쓴다)
from fastapi import APIRouter

from app.domains.legal.repository import LegalRepository
from app.domains.legal.schemas import LegalDocument, LegalDocumentSummary

router = APIRouter(prefix="/legal", tags=["Legal"])


@router.get("", response_model=list[LegalDocumentSummary])
async def list_legal_documents():
    return LegalRepository().list()


@router.get("/{key}", response_model=LegalDocument)
async def get_legal_document(key: str):
    return LegalRepository().get_or_404(key)
